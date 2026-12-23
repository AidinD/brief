/**
 * Whether a promise made in chat looks finished on the task board.
 *
 * It exists because people keep promises without going back to the chat to say so:
 * the card is moved to done and the message still reads as open. The board stays
 * on this machine, so this is compared by code and never by the reach session.
 *
 * Words in common are a hint and not proof, so the answer is only ever a mark.
 * Nothing here removes a promise from the list.
 */

/** Words shorter than this say little: "och", "the", "med". */
const SHORTEST_WORD = 4;
/** "publicera" and "publiceringen" are one thing. */
const STEM = 5;
/** Words about promising and not about what was promised. */
const EMPTY_STEMS = new Set(['åter', 'återk', 'kolla', 'kolle', 'fixar', 'fixa', 'testa', 'check', 'will', 'with', 'från', 'inför', 'till', 'skick', 'efter', 'about', 'that', 'this']);

/** @typedef {{ stems: Set<string>, completedAt: number }} FinishedCard */

/** @param {string} text */
const stemsOf = (text) =>
  new Set(
    (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])
      .filter((word) => word.length >= SHORTEST_WORD)
      .map((word) => word.slice(0, STEM))
      .filter((stem) => !EMPTY_STEMS.has(stem))
  );

/** @param {unknown} board The parsed `todos.json`, or null. @returns {FinishedCard[]} */
export function finishedCards(board) {
  const todos = /** @type {any} */ (board)?.todos;
  return (Array.isArray(todos) ? todos : [])
    .filter((todo) => todo?.status === 'done' && typeof todo.text === 'string' && Number.isFinite(todo.completedAt))
    .map((todo) => ({ stems: stemsOf(todo.text), completedAt: todo.completedAt }));
}

/**
 * Mark the promises that a card finished since then looks like: at least two words
 * that say something, and at least half of the promise's.
 *
 * @param {import('./due.js').Candidates} slack @param {FinishedCard[]} finished
 * @returns {import('./due.js').Candidates}
 */
export function markFinished(slack, finished) {
  if (slack.state !== 'ok') {
    return slack;
  }
  return {
    state: 'ok',
    items: slack.items.map((item) => {
      const promised = stemsOf(item.text);
      const since = new Date(`${item.promised}T00:00:00`).getTime();
      const alike = finished.some(({ stems, completedAt }) => {
        const shared = [...promised].filter((stem) => stems.has(stem)).length;
        return completedAt >= since && shared >= 2 && shared * 2 >= promised.size;
      });
      return alike && item.maybeDone === undefined ? { ...item, maybeDone: 'jot' } : item;
    })
  };
}
