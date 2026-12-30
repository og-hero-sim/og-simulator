/** Tests the bag as it is now: the puzzles only fight when asked (the owner, 2026-12-30: "add a check button rather than always testing on every move"). */
export function CheckButton({ can, asked, part, title, onCheck }: { can: boolean; asked: boolean; /** How much is done, 0 to 1. */ part: number; title: string; onCheck: () => void }) {
  return (
    <button className="primary puzzle-check" disabled={!can || asked} title={title} onClick={onCheck}>
      {!asked ? 'Check' : part >= 1 ? 'Checked' : `Checking${part ? ` ${Math.floor(100 * part)}%` : '…'}`}
    </button>
  );
}
