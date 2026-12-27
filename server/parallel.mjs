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

/** ทำพร้อมกันได้เท่าที่ weight รวมไม่เกิน limit และไม่เกิน lanes งาน หยิบงานแรกในแถวที่ยังพอที่ · งานที่หนักเกินทำคนเดียว */
export async function inBudget(tasks, limit, lanes, fn) {
  const waiting = [...tasks];
  const busy = new Map();
  while (waiting.length || busy.size) {
    const load = [...busy.values()].reduce((sum, w) => sum + w, 0);
    const next = busy.size < lanes ? waiting.findIndex((task) => !load || load + task.weight <= limit) : -1;
    if (next >= 0) {
      const [task] = waiting.splice(next, 1);
      const work = fn(task).finally(() => busy.delete(work));
      busy.set(work, task.weight);
    } else await Promise.race(busy.keys());
  }
}
