// The Team G1589 mark: five arcs (five studies) closing round one name. Drawn in currentColor.
export function logo(label) {
  const a = label ? `role="img" aria-label="${label}"` : `aria-hidden="true" focusable="false"`;
  return `<svg class="g-logo" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" ${a}>`
    + `<g fill="none" stroke="currentColor" stroke-width="10" stroke-linecap="round"><path d="M114.6 17.3A84 84 0 0 1 174.2 60.6"/><path d="M183.2 88.3A84 84 0 0 1 160.4 158.4"/><path d="M136.8 175.5A84 84 0 0 1 63.2 175.5"/><path d="M39.6 158.4A84 84 0 0 1 16.8 88.3"/><path d="M25.8 60.6A84 84 0 0 1 85.4 17.3"/></g>`
    + `<g fill="currentColor"><circle cx="100" cy="16" r="5.5"/><circle cx="179.9" cy="74" r="5.5"/><circle cx="149.4" cy="168" r="5.5"/><circle cx="50.6" cy="168" r="5.5"/><circle cx="20.1" cy="74" r="5.5"/></g>`
    + `<text x="100" y="116" text-anchor="middle" font-family="'Bricolage Grotesque', 'Arial Black', sans-serif" font-weight="800" font-size="45" letter-spacing="-1.5" fill="currentColor">G1589</text></svg>`;
}
