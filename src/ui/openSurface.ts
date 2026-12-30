const CARD = 'li.obsidian-taskcard';
const openSurfaces = new WeakMap<Element, number>();

/** Svelte action for a popover that floats out of a card (+ menu, value
 * suggestions, project picker). It marks the card while the popover is open,
 * so styles.css can raise that card above its neighbours. */
export function openSurface(node: HTMLElement) {
  const cards: Element[] = [];
  for (let card = node.closest(CARD); card; card = card.parentElement?.closest(CARD)) {
    cards.push(card);
    openSurfaces.set(card, (openSurfaces.get(card) ?? 0) + 1);
    card.classList.add('has-open-surface');
  }
  return {
    destroy() {
      for (const card of cards) {
        const left = openSurfaces.get(card) - 1;
        openSurfaces.set(card, left);
        if (left === 0) card.classList.remove('has-open-surface');
      }
    }
  };
}
