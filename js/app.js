import { openDb, requestPersist } from './storage.js';
import { mountHome } from './ui/home.js';
import { mountCharacters } from './ui/characters.js';
import { mountNewStory } from './ui/newStory.js';
import { mountSettings } from './ui/settingsScreen.js';
import { mountGame } from './ui/game.js';

let currentUnmount = null;

function parseRoute() {
  const raw = (location.hash || '#/').replace(/^#/, '');
  const [pathPart, queryPart] = raw.split('?');
  const path = pathPart.startsWith('/') ? pathPart : `/${pathPart}`;
  const query = new URLSearchParams(queryPart || '');
  const parts = path.split('/').filter(Boolean);

  if (parts.length === 0) return { name: 'home', params: {}, query };
  if (parts[0] === 'characters') {
    if (parts[1] === 'new') return { name: 'characterEdit', params: { id: null }, query };
    if (parts[1]) return { name: 'characterEdit', params: { id: parts[1] }, query };
    return { name: 'characters', params: {}, query };
  }
  if (parts[0] === 'new') return { name: 'newStory', params: {}, query };
  if (parts[0] === 'settings') return { name: 'settings', params: {}, query };
  if (parts[0] === 'play' && parts[1]) return { name: 'play', params: { storyId: parts[1] }, query };
  return { name: 'home', params: {}, query };
}

async function renderRoute() {
  const app = document.getElementById('app');
  if (!app) return;

  if (typeof currentUnmount === 'function') {
    try {
      await currentUnmount();
    } catch (err) {
      console.warn('unmount error:', err);
    }
    currentUnmount = null;
  }

  app.innerHTML = '';
  const route = parseRoute();

  if (route.name === 'characters' || route.name === 'characterEdit') {
    currentUnmount = await mountCharacters(app, route.params);
  } else if (route.name === 'newStory') {
    currentUnmount = await mountNewStory(app, route.params);
  } else if (route.name === 'settings') {
    currentUnmount = await mountSettings(app, route.params);
  } else if (route.name === 'play') {
    currentUnmount = await mountGame(app, route.params, route.query);
  } else {
    currentUnmount = await mountHome(app, route.params);
  }
}

export function navigate(hash) {
  if (location.hash === hash) {
    renderRoute();
  } else {
    location.hash = hash;
  }
}

function registerServiceWorker() {
  const isLocal = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || isLocal)) {
    navigator.serviceWorker.register('./sw.js').catch((err) => {
      console.warn('SW registration skipped:', err?.message || err);
    });
  }
}

async function boot() {
  try {
    await openDb();
    requestPersist();
  } catch (err) {
    console.error('Database init error:', err);
  }

  if (!location.hash) {
    history.replaceState(null, '', '#/');
  }

  window.addEventListener('hashchange', renderRoute);
  registerServiceWorker();
  await renderRoute();
}

boot();
