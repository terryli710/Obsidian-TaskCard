/** @jest-environment jsdom */
import { openSurface } from '../src/ui/openSurface';

function popoverIn(card: Element) {
  return card.appendChild(document.createElement('div'));
}

afterEach(() => { document.body.innerHTML = ''; });

test('marks the card while a popover is open', () => {
  document.body.innerHTML = '<ul><li class="obsidian-taskcard"><div></div></li><li class="obsidian-taskcard"></li></ul>';
  const [card, neighbour] = document.querySelectorAll('li');
  const popover = openSurface(popoverIn(card.firstElementChild!));

  expect(card.classList.contains('has-open-surface')).toBe(true);
  expect(neighbour.classList.contains('has-open-surface')).toBe(false);
  popover.destroy();
  expect(card.classList.contains('has-open-surface')).toBe(false);
});

test('keeps the mark until the last popover of the card closes', () => {
  document.body.innerHTML = '<ul><li class="obsidian-taskcard"></li></ul>';
  const card = document.querySelector('li')!;
  const first = openSurface(popoverIn(card));
  const second = openSurface(popoverIn(card));

  first.destroy();
  expect(card.classList.contains('has-open-surface')).toBe(true);
  second.destroy();
  expect(card.classList.contains('has-open-surface')).toBe(false);
});

test('marks every card around the popover, and unmarks them after it left the page', () => {
  document.body.innerHTML = '<ul><li class="obsidian-taskcard" id="outer"><ul><li class="obsidian-taskcard" id="inner"></li></ul></li></ul>';
  const outer = document.getElementById('outer')!;
  const inner = document.getElementById('inner')!;
  const node = popoverIn(inner);
  const popover = openSurface(node);

  expect([outer, inner].every(card => card.classList.contains('has-open-surface'))).toBe(true);
  node.remove();
  popover.destroy();
  expect([outer, inner].some(card => card.classList.contains('has-open-surface'))).toBe(false);
});

test('a popover outside a card is left alone', () => {
  const popover = openSurface(document.body.appendChild(document.createElement('div')));
  expect(() => popover.destroy()).not.toThrow();
});
