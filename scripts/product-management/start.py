"""Keep the Windows logon task attached to the WSL product server."""

import argparse
import os
from pathlib import Path
import subprocess


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("distribution")
    parser.add_argument("repository")
    parser.add_argument("node")
    args = parser.parse_args()

    folder = Path(os.environ["LOCALAPPDATA"]) / "Plunode" / "product-management"
    folder.mkdir(parents=True, exist_ok=True)
    wsl = Path(os.environ["SystemRoot"]) / "System32" / "wsl.exe"
    # Make the same Node available to child tools such as the Codex CLI.
    launch = 'node="$1"; export PATH="${node%/*}:$PATH"; exec "$node" --import tsx scripts/product-management/server.ts'
    with (folder / "startup.log").open("wb") as log:
        return subprocess.run(
            [str(wsl), "-d", args.distribution, "--cd", args.repository, "--exec",
             "/bin/bash", "-c", launch, "product-management", args.node],
            stdin=subprocess.DEVNULL, stdout=log, stderr=subprocess.STDOUT,
            creationflags=subprocess.CREATE_NO_WINDOW, check=False,
        ).returncode


if __name__ == "__main__":
    raise SystemExit(main())
