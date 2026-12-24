/** ทำทีละ n งานพร้อมกัน · ผลลัพธ์เรียงตามเดิม */
export async function inParallel(items, n, fn) {
  const results = [];
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, worker));
  return results;
}
