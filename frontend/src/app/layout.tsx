import "./globals.css";
export const metadata = { title: "SuccessHub | 顧客管理" };
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ja">
      <body>{children}</body>
    </html>
  );
}
