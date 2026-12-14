/** Bỏ dấu tiếng Việt và viết thường: "Đếm đoạn" → "dem doan". */
const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/gi, 'd').toLowerCase();

/** Mọi từ trong ô tìm đều có trong chuỗi, không cần đúng dấu hay thứ tự. */
export const matches = (text: string, query: string) => {
  const t = plain(text);
  return plain(query).split(/\s+/).every(w => t.includes(w));
};
