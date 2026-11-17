import './navigation.css';

// Published viewers are siblings under apps/cislunar/. Relative links also
// work when the entire website is previewed beneath another URL prefix.
export function mountAppNavigation(current) {
  const header = document.querySelector('#app > header');
  header.classList.add('app-header');
  document.querySelector('#app').classList.add('has-app-navigation');
  const local = port => {
    const url = new URL(window.location.href);
    url.port = String(port); url.pathname = '/'; url.search = ''; url.hash = '';
    return url.href;
  };
  const development = import.meta.env.DEV;
  const home = import.meta.env.VITE_SITE_HOME || 'http://meekohi.com/';
  const links = [
    ['home', 'Home', development ? home : '../../../'],
    ['live', 'Live Orbit Lab', development ? local(5174) : '../live/'],
    ['catalog', 'Catalog Observatory', development ? local(5175) : '../catalog/'],
  ];
  const nav = document.createElement('nav');
  nav.className = 'app-navigation'; nav.setAttribute('aria-label', 'Apps and cislunar tools');
  for (const [id, label, href] of links) {
    const link = document.createElement('a'); link.href = href; link.textContent = label;
    if (id === current) link.setAttribute('aria-current', 'page');
    nav.append(link);
  }
  header.append(nav);
}
