/** Keep first spelling and first appearance. Untitled drafts stay independent.
 * @template {{ movie: string }} T
 * @param {T[]} items
 * @returns {{movie: string, items: T[]}[]}
 */
export function groupItems(items) {
  const byMovie = new Map();
  for (const item of items) {
    const key = item.movie.normalize("NFC").replace(/\s+/gu, "") || Symbol();
    if (!byMovie.has(key)) byMovie.set(key, { movie: item.movie.trim(), items: [] });
    byMovie.get(key).items.push(item);
  }
  return [...byMovie.values()];
}

/** @template {{ movie: string }} T
 * @param {T[]} items
 * @returns {T[]}
 */
export function stableGroupItemsByMovie(items) {
  return groupItems(items).flatMap(group => group.items);
}

/** Keep a movie on one page whenever possible. Repeat the title on overflow.
 * @template T
 * @param {{movie: string, items: T[]}[]} groups
 * @returns {{movie: string, items: T[]}[][]}
 */
export function paginateGroups(groups, maxRows = 8) {
  if (!Number.isInteger(maxRows) || maxRows < 1) throw new RangeError("maxRows");
  const pages = [[]];
  let used = 0;
  for (const { movie, items } of groups) {
    for (let start = 0; start < items.length; start += maxRows) {
      const rows = items.slice(start, start + maxRows);
      if (used + rows.length > maxRows) {
        pages.push([]);
        used = 0;
      }
      pages[pages.length - 1].push({ movie, items: rows });
      used += rows.length;
    }
  }
  return pages;
}

/** @template {{id: string}} T
 * @param {T[]} items
 * @param {string} id
 * @param {string} target
 */
export function moveToTarget(items, id, target) {
  const from = items.findIndex(item => item.id === id);
  const to = items.findIndex(item => item.id === target);
  if (from < 0 || to < 0 || from === to) return items;
  const result = [...items];
  result.splice(to, 0, ...result.splice(from, 1));
  return result;
}
