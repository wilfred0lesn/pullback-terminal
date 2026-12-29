/** Er en dialog åben på den side, man ser? En dialog på en skjult side (Next gemmer de seneste sider) tæller ikke. */
export const dialogOpen = () => [...document.querySelectorAll('[aria-modal="true"]')].some((el) => el.checkVisibility());
