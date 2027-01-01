/** The welcome card and the tour: which of them is showing. */
import { useRef, useState } from 'react';
import { guideDone } from '../components/Landing';

export function useTutorial() {
  const [showGuide, setShowGuide] = useState(() => !guideDone.get());
  const closeLanding = () => {
    guideDone.set(true);
    setShowGuide(false);
  };
  /** The tutorial: asking whether to start it, then running. */
  const [askTour, setAskTour] = useState(false);
  const [touring, setTouring] = useState(false);
  /** The account as the tour started: if the profile was filled in during it, the end offers a backup. */
  const tourStartAccount = useRef<string | null>(null);
  const [askBackup, setAskBackup] = useState(false);
  return { showGuide, setShowGuide, closeLanding, askTour, setAskTour, touring, setTouring, tourStartAccount, askBackup, setAskBackup };
}
export type Tutorial = ReturnType<typeof useTutorial>;
