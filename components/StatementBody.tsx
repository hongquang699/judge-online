'use client';
/** Nội dung đề đã dựng thành HTML; nút "Sao chép" ở mỗi khối ví dụ. */
export function StatementBody({ html }: { html: string }) {
  const copy = (e: React.MouseEvent) => {
    const button = (e.target as Element).closest<HTMLButtonElement>('.sample > button');
    if (!button) return;
    // navigator.clipboard không có khi mở web bằng http://192.168…, nên sao chép qua một ô tạm.
    const area = document.createElement('textarea');
    area.value = `${button.nextElementSibling!.textContent}\n`;
    area.style.cssText = 'position:fixed;top:0;opacity:0';
    document.body.append(area);
    area.select();
    const done = document.execCommand('copy');
    area.remove();
    button.focus();
    button.textContent = done ? 'Đã chép' : 'Không chép được';
    setTimeout(() => { button.textContent = 'Sao chép'; }, 1500);
  };
  return <div className="statement" onClick={copy} dangerouslySetInnerHTML={{ __html: html }} />;
}
