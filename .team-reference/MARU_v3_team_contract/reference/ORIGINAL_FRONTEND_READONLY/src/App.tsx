import { useEffect } from 'react';
import type { ReactElement } from 'react';
import { templates } from './templates';
import './styles.css';

type TemplateKey = keyof typeof templates;

interface LegacySectionProps {
  templateKey: TemplateKey;
}

function LegacySection({ templateKey }: LegacySectionProps): ReactElement {
  // Isolated existing DOM markup: React mounts it once, then the legacy controller manages its interactions.
  return <div className="react-legacy-section" style={{display:'contents'}} dangerouslySetInnerHTML={{__html: templates[templateKey]}} />;
}

function Sidebar(): ReactElement { return <LegacySection templateKey="sidebar" />; }
function Screen({ templateKey }: LegacySectionProps): ReactElement { return <LegacySection templateKey={templateKey} />; }

function Main(): ReactElement {
  return <main className="main">
    <Screen templateKey="topbar" />
    <Screen templateKey="accountLoginOverlay" />
    <Screen templateKey="view-home" />
    <Screen templateKey="createShowOverlay" />
    <Screen templateKey="view-myshows" />
    <Screen templateKey="view-editor" />
    <Screen templateKey="visitorExhibitionOverlay" />
    <Screen templateKey="view-gallery" />
    <Screen templateKey="view-simulation" />
    <Screen templateKey="view-previsit" />
    <Screen templateKey="view-installation" />
  </main>;
}

function Overlays(): ReactElement {
  return <>
    <LegacySection templateKey="addArtModal" />
    <LegacySection templateKey="publishFinalOverlay" />
    <LegacySection templateKey="pathConsentModal" />
    <LegacySection templateKey="immersiveExhibition" />
    <LegacySection templateKey="toast" />
    <LegacySection templateKey="inviteModal" />
  </>;
}

export default function App(): ReactElement {
  useEffect(() => {
    // Load the existing interaction controller after all React screen elements have been mounted.
    // Single-app initialization intentionally does not use StrictMode's development double-effect.
    import('./legacy-controller').catch(err => {
      console.error('MARU controller initialization failed:', err);
    });
  }, []);

  return <>
    <div className="app"><Sidebar /><Main /></div>
    <Overlays />
  </>;
}
