import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { HouseGallery } from './components/house/HouseGallery';
import './styles/tokens.css';
import './styles/base.css';
import './styles/shell.css';
import './styles/chat.css';
import './styles/cards.css';
import './styles/details.css';
import './styles/modals.css';
import './styles/viewer.css';
import './styles/computer.css';
import './styles/voice.css';
import './styles/visual.css';
import './styles/draft.css';
import './styles/files.css';
import './styles/preview.css';
// The house cloth, dressed on last (docs/house-cloth.md): the tokens, then the mapping.
import '@design/fonts.css';
import '@design/tokens.css';
import './styles/house.css';
import './styles/screens.css';
import './styles/signin-note.css';
import './styles/house-parts.css';
import './styles/library.css';
import './styles/docs.css';
import './styles/plane.css';
// @ts-expect-error — plain JS module from the design system; its types live beside it in ember.d.ts
import { startEmbers } from '@design/ember.js';
import { followViewport } from './lib/viewport';

// The hearth burns behind the whole app, as it does in Rödd.
const hearth = document.createElement('canvas');
hearth.id = 'ember-bg';
hearth.setAttribute('aria-hidden', 'true');
document.body.prepend(hearth);
startEmbers(hearth);

// the shell is as tall as the screen above a phone's keyboard (lib/viewport.ts)
followViewport();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {/* ?gallery shows the shared parts in every state (plan 259 §15.15), with no hall behind them */}
    {new URLSearchParams(location.search).has('gallery') ? <HouseGallery /> : <App />}
  </StrictMode>,
);
