/** The question before the tour, and the tour. */
import { Dialog } from '../components/Dialog';
import { guideDone } from '../components/Landing';
import type { Page } from '../components/Sidebar';
import { APP_TOUR, Tour } from '../components/Tour';
import { getSettings, setSettings } from '../settings';
import type { Loadouts } from './useLoadouts';
import type { Navigation } from './useNavigation';
import type { Tutorial } from './useTutorial';

interface Props {
  tutorial: Tutorial;
  nav: Navigation;
  /** The account as saved: if it changed during the tour, the end offers a backup. */
  accountText: string | null;
  setSide: Loadouts['setSide'];
}

export function TutorialWindows({ tutorial, nav: { setTab, mobile, small, setMenuOpen }, accountText, setSide }: Props) {
  const { askTour, setAskTour, touring, setTouring, setShowGuide, tourStartAccount, setAskBackup } = tutorial;
  return (
    <>
      {askTour && (
        <Dialog
          title="Take the tour?"
          onCancel={() => setAskTour(false)}
          actions={[
            {
              label: 'Start the tour',
              kind: 'primary',
              onClick: () => {
                setAskTour(false);
                setSide('me');
                // The welcome card makes way: the tour ends on the Tutorial button that replaces it.
                guideDone.set(true);
                setShowGuide(false);
                tourStartAccount.current = accountText;
                setTouring(true);
                if (getSettings().sidebarHidden) setSettings({ sidebarHidden: false }); // the tour shows the sidebar
              },
            },
          ]}
        >
          <p className="small">A few minutes. It moves between the tabs, highlights each part with a short explanation, and lets you fill in your profile on the way. You can skip it at any step.</p>
        </Dialog>
      )}
      {touring && (
        <Tour
          steps={APP_TOUR}
          onTab={(t) => setTab(t as Page)}
          onStep={(x) => (mobile || small) && setMenuOpen(/^(sidebar|topbar)/.test(x.target ?? ''))}
          onClose={() => {
            setTouring(false);
            setMenuOpen(false);
            setTab('bag');
            // Done with the tour = done with the welcome card; the Tutorial button stays in the sidebar.
            guideDone.set(true);
            setShowGuide(false);
            if (accountText !== tourStartAccount.current) setAskBackup(true);
          }}
        />
      )}
    </>
  );
}
