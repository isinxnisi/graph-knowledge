import { KG_ADMIN_PRODUCTS_PATH, PRODUCT_MANAGER_ORIGIN } from "../lib/domain/kg-admin-products";
import styles from "./KgAdmin.module.css";

export default function KgAdminProducts({ locale }: { locale: "ja" | "en" }) {
  return <>
    <div className={styles.productActions}>
      <a href={PRODUCT_MANAGER_ORIGIN} target="_blank" rel="noreferrer">
        {locale === "ja" ? "開発PCで編集・公開 ↗" : "Edit and publish on the development computer ↗"}
      </a>
    </div>
    <iframe
      className={styles.productFrame}
      title={locale === "ja" ? "商品管理" : "Product management"}
      src={KG_ADMIN_PRODUCTS_PATH}
      referrerPolicy="no-referrer"
      sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"
      allow="clipboard-write; loopback-network; local-network-access"
    />
  </>;
}
