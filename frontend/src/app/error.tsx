"use client";
export default function PageError({ reset }: { reset: () => void }) {
  return (
    <main className="signin">
      <section className="panel">
        <h1>画面を表示できませんでした</h1>
        <button onClick={reset}>再試行</button>
        <a href="/customers">顧客一覧に戻る</a>
      </section>
    </main>
  );
}
