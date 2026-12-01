"""Single-session transport for an approved production release."""
from contextlib import contextmanager
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import shlex
import shutil
import stat
import subprocess
import tarfile
import tempfile
import time
import uuid

from production_image_verification import digest, emit
from production_release_plan import HEX, require, validate_plan

SPOOL = Path('/tmp')
SESSION = re.compile(r'[0-9a-f]{32}')


def plan_hash(plan):
    return hashlib.sha256(json.dumps(plan, sort_keys=True, separators=(',', ':')).encode()).hexdigest()


def spool_path(session):
    require(SESSION.fullmatch(session), 'Invalid release session')
    return SPOOL / ('plunode-delivery-' + session)


def wait_seconds(value):
    require(0 < value <= 7200, 'The delivery deadline must be within two hours')
    return value


@contextmanager
def delivery_dir(path, owner):
    descriptor = os.open(path, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        info = os.fstat(descriptor)
        require(info.st_uid == owner and stat.S_IMODE(info.st_mode) == 0o700,
                'The delivery inbox must be private and owned by the SSH operator')
        yield descriptor
    finally:
        os.close(descriptor)


@contextmanager
def operator_file(directory, name, owner):
    descriptor = os.open(name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=directory)
    with os.fdopen(descriptor, 'rb') as stream:
        info = os.fstat(stream.fileno())
        require(stat.S_ISREG(info.st_mode) and info.st_uid == owner and info.st_nlink == 1
                and not info.st_mode & 0o077, 'The delivery file must be a private regular file')
        yield stream


def read_control(directory, name, owner):
    with operator_file(directory, name, owner) as stream:
        raw = stream.read(1024 * 1024 + 1)
    require(len(raw) <= 1024 * 1024, 'The delivery control file is too large')
    value = json.loads(raw)
    require(isinstance(value, dict), 'Invalid delivery control file')
    return value


def publish_result(directory, name, data):
    descriptor = os.open(name, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW,
                         0o644, dir_fd=directory)
    with os.fdopen(descriptor, 'wb') as stream:
        os.fchmod(stream.fileno(), 0o644)
        stream.write(data)


def unpack_delivery(stream, directory, names):
    remaining = set(names)
    size = os.fstat(stream.fileno()).st_size
    require(size <= shutil.disk_usage(directory).free, 'Insufficient disk space for the release stage')
    with tarfile.open(fileobj=stream, mode='r|') as archive:
        for member in archive:
            require(member.name in remaining and member.isreg() and 0 <= member.size <= size,
                    'Unexpected file in the release delivery')
            remaining.remove(member.name)
            path = directory / member.name
            path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
            with path.open('xb') as output:
                shutil.copyfileobj(archive.extractfile(member), output)
    require(not remaining, 'The release delivery is incomplete')


def receive(session, approved, timeout, owner, *, home, preflight, stage_names, verify, activate):
    require(HEX.fullmatch(approved), 'Invalid approved plan fingerprint')
    deadline = time.monotonic() + wait_seconds(timeout)
    with delivery_dir(spool_path(session), owner) as inbox:
        accepted = validate_plan(read_control(inbox, 'plan.json', owner))
        require(plan_hash(accepted) == approved, 'The plan differs from the authorized plan')
        preflight(accepted)
        publish_result(inbox, 'ready', (approved + '\n').encode())
        emit('ready-for-build', sourceCommit=accepted['sourceCommit'])
        while time.monotonic() < deadline:
            try:
                os.stat('cancel', dir_fd=inbox, follow_symlinks=False)
            except FileNotFoundError:
                pass
            else:
                raise ValueError('The release was cancelled before delivery')
            try:
                delivery = read_control(inbox, 'delivery.json', owner)
            except FileNotFoundError:
                time.sleep(2)
                continue
            break
        else:
            raise ValueError('The authorized delivery window expired before cutover')
        require(set(delivery) == {'archive', 'seal'} and all(HEX.fullmatch(v) for v in delivery.values()),
                'Invalid delivery checksums')
        stage = home / ('plunode-release-' + accepted['sourceCommit'][:12] + '-' + session)
        with tempfile.TemporaryDirectory(prefix='.plunode-delivery-', dir=home) as scratch:
            with operator_file(inbox, 'release.tar', owner) as stream:
                actual = hashlib.sha256()
                for chunk in iter(lambda: stream.read(1024 * 1024), b''):
                    actual.update(chunk)
                require(actual.hexdigest() == delivery['archive'], 'The delivery archive checksum differs')
                stream.seek(0)
                unpack_delivery(stream, Path(scratch), stage_names(accepted))
            uploaded, manifest = verify(Path(scratch), delivery['seal'])
            require(plan_hash(uploaded) == approved, 'The sealed release differs from the authorized plan')
            require(time.monotonic() < deadline, 'The authorized delivery window expired before cutover')
            require(not stage.exists(), 'The root release stage already exists')
            Path(scratch).rename(stage)
        emit('cutover-started', stage=str(stage), build=manifest['build'])
        after = activate(stage, delivery['seal'])
        emit('cutover-finished', stage=str(stage), build=manifest['build'])
        if after:
            try:
                publish_result(inbox, 'baseline-after.json', (json.dumps(after, indent=2) + '\n').encode())
            except OSError:
                emit('next-baseline-unavailable', stage=str(stage))


def package(stage, archive, names):
    with tarfile.open(archive, 'x', format=tarfile.GNU_FORMAT) as tar:
        for name in names:
            tar.add(stage / name, arcname=name, recursive=False)


class Connection:
    def __init__(self, host, config):
        self.ssh = ['ssh', '-oBatchMode=yes', '-oConnectTimeout=10']
        if config:
            self.ssh.extend(['-F', str(config)])
        self.host = host

    def out(self, command, *, data=None, stdin=None, timeout=30, check=True):
        if data is None and stdin is None:
            stdin = subprocess.DEVNULL
        return subprocess.run([*self.ssh, '-T', '--', self.host, command], input=data, stdin=stdin,
                              timeout=timeout, check=check, stdout=subprocess.PIPE)

    def authorize(self, command):
        # OpenSSH owns terminal input and the VPS sudo prompt handles the password.
        return subprocess.Popen([*self.ssh, '-tt', '--', self.host, shlex.join(command)])


def run_release(plan, work, connection, runner, timeout, *, prepare, stage_names, verify, verify_https, prepared=None):
    deadline = time.monotonic() + wait_seconds(timeout)
    runner = PurePosixPath(runner)
    require(runner.parent.is_relative_to('/root') and '..' not in runner.parts
            and runner.name == 'production_release.py', 'Choose an installed release runner under /root')
    work.mkdir(mode=0o700)
    stage = prepared if prepared else work / 'sealed'
    archive = work / 'release.tar'
    approved = plan_hash(plan)
    session = uuid.uuid4().hex
    inbox = shlex.quote(str(spool_path(session)))
    data = (json.dumps(plan, ensure_ascii=False, indent=2) + '\n').encode()
    (work / 'approved-plan.json').write_bytes(data)

    emit('approved-release', sourceCommit=plan['sourceCommit'], previousBuild=plan['baseline']['build'],
         web=plan['web'], workers=plan['workers'], migrations=plan['migrations'], recovery=plan['recovery'])
    connection.out(f'umask 077; mkdir -- {inbox} && cat > {inbox}/plan.json', data=data)
    remote = connection.authorize(['sudo', '-p', '[Plunode] VPS sudo password: ', '--', '/usr/bin/python3',
                                   '-Es', str(runner), 'receive', '--session', session,
                                   '--plan-sha256', approved, '--wait-seconds', str(timeout)])
    offered = False
    try:
        while time.monotonic() < deadline:
            require(remote.poll() is None, 'The VPS receiver exited before authorizing the build')
            ready = connection.out(f'test -f {inbox}/ready && cat -- {inbox}/ready', check=False)
            if ready.returncode == 0 and ready.stdout.decode().strip() == approved:
                break
            require(ready.returncode in (0, 1), 'Unable to check the authorized VPS session')
            time.sleep(2)
        else:
            raise ValueError('The VPS authentication or audit did not finish within the delivery window')
        if not prepared:
            prepare(stage, plan)
        seal = digest(stage / 'RELEASE-SHA256SUMS')
        staged_plan, manifest = verify(stage, seal)
        require(plan_hash(staged_plan) == approved, 'Prepared stage differs from the approved plan')
        package(stage, archive, stage_names(plan))
        delivery = (json.dumps({'archive': digest(archive), 'seal': seal}) + '\n').encode()
        remaining = deadline - time.monotonic()
        require(remote.poll() is None and remaining > 0, 'The authorized VPS session expired during build')
        with archive.open('rb') as stream:
            connection.out(f'umask 077; cat > {inbox}/release.partial && mv -- {inbox}/release.partial {inbox}/release.tar',
                           stdin=stream, timeout=remaining)
        require(remote.poll() is None and time.monotonic() < deadline, 'The authorized VPS session expired during transfer')
        # A lost reply may mean the worker already accepted the delivery.
        offered = True
        connection.out(f'umask 077; cat > {inbox}/delivery.partial && mv -- {inbox}/delivery.partial {inbox}/delivery.json',
                       data=delivery)
        require(remote.wait() == 0, 'The VPS cutover failed or disconnected. Check its release journal before retrying.')
        verify_https(manifest['build'])
        try:
            result = connection.out(f'test -f {inbox}/baseline-after.json && cat -- {inbox}/baseline-after.json', check=False)
            if result.returncode == 0:
                (work / 'baseline-after.json').write_bytes(result.stdout)
            connection.out(f'rm -f -- {inbox}/plan.json {inbox}/ready {inbox}/release.tar {inbox}/delivery.json '
                           f'{inbox}/baseline-after.json && rmdir -- {inbox}')
        except (OSError, subprocess.SubprocessError):
            emit('delivery-cleanup-pending', session=session)
    finally:
        if not offered and remote.poll() is None:
            try:
                connection.out(f'umask 077; touch -- {inbox}/cancel', timeout=10, check=False)
                remote.wait(timeout=6)
            except (OSError, subprocess.SubprocessError):
                remote.terminate()
        archive.unlink(missing_ok=True)
