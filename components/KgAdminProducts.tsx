"use client";
import { useEffect, useRef, useState } from "react";
import { PRODUCT_MANAGER_FRAME, PRODUCT_MANAGER_ORIGIN, PRODUCT_MANAGER_READY } from "../lib/domain/kg-admin-products";
import styles from "./KgAdmin.module.css";

const copy = {
  ja: {
    title: "商品管理",
    ready: "開発PCで起動している商品管理に接続します。ブラウザーから許可を求められた場合は、このPCへの接続を許可してください。",
    connecting: "開発PCの商品管理に接続中…",
    unavailable: "接続できませんでした。開発PCで商品管理を起動し、ブラウザーのローカル接続設定を確認してから再接続してください。",
    connect: "このPCの商品管理に接続",
    retry: "再接続",
    local: "ローカル画面を開く ↗",
  },
  en: {
    title: "Product management",
    ready: "Connect to product management running on this computer. If your browser asks for permission, allow the connection to this computer.",
    connecting: "Connecting to product management on this computer…",
    unavailable: "Unable to connect. Start product management on this computer and check your browser’s local connection permission before retrying.",
    connect: "Connect to this computer",
    retry: "Reconnect",
    local: "Open the local page ↗",
  },
};

export default function KgAdminProducts({ locale }: { locale: "ja" | "en" }) {
  const t = copy[locale];
  const frame = useRef<HTMLIFrameElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<"idle" | "connecting" | "ready" | "unavailable">("idle");

  useEffect(() => {
    function onMessage(event: MessageEvent) {
      if (event.origin !== PRODUCT_MANAGER_ORIGIN || event.source !== frame.current?.contentWindow || event.data !== PRODUCT_MANAGER_READY) return;
      window.clearTimeout(timer.current);
      setState("ready");
    }
    window.addEventListener("message", onMessage);
    return () => {
      window.removeEventListener("message", onMessage);
      window.clearTimeout(timer.current);
    };
  }, []);

  function connect() {
    window.clearTimeout(timer.current);
    setState("connecting");
    setAttempt(current => current + 1);
    timer.current = window.setTimeout(() => setState("unavailable"), 12_000);
  }

  return <>
    {state !== "ready" && <div className={styles.productConnection}>
      <div className={styles.heading}><h1>{t.title}</h1></div>
      <p role="status">{state === "idle" ? t.ready : state === "connecting" ? t.connecting : t.unavailable}</p>
      <div className={styles.productActions}>
        <button type="button" onClick={connect} disabled={state === "connecting"}>{attempt ? t.retry : t.connect}</button>
        <a href={PRODUCT_MANAGER_ORIGIN} target="_blank" rel="noreferrer">{t.local}</a>
      </div>
    </div>}
    {attempt > 0 && <iframe
      key={attempt}
      ref={frame}
      className={styles.productFrame}
      title={t.title}
      src={PRODUCT_MANAGER_ORIGIN + PRODUCT_MANAGER_FRAME}
      hidden={state !== "ready"}
      referrerPolicy="no-referrer"
      sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"
      allow="loopback-network; local-network-access; clipboard-write"
    />}
  </>;
}
