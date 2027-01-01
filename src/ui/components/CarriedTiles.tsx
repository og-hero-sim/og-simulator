/** What is carried over from earlier battles of the run, as tiles to fill in. */
import type { GameData } from '../../engine/loader';
import { StatTile } from './Chips';
import { statusIcon } from '../assets';
import { AbbrevInput } from './AbbrevInput';

/** The bonus ATK a carry-over skill already gained this run (the stats page adds it to base ATK): fights start with it. */
export function CarriedAtkTile({ names, value, onChange }: { names: string[]; value: string | number; onChange: (atk: string) => void }) {
  const short = names.map((n) => n.split(': ').at(-1)).join(' + ');
  return (
    <div className="carried-atk edit-tiles" title={`Bonus ATK that ${names.join(' and ')} already gained this run: the amount the stats page adds to your base ATK. Every fight starts with it.`}>
      <StatTile
        icon={statusIcon('Attack')}
        label={`${short} ATK`}
        value={
          <span className="carried-value">
            +
            <AbbrevInput label={`${short} bonus ATK already gained`} value={value} onCommit={onChange} width={72} />
          </span>
        }
      />
    </div>
  );
}

/** How much a counter status charged last round, for an artifact that carries part of it over. */
export function CarriedCounterTile({ data, status, from, value, onChange }: { data: GameData; status: string; from: string; value: string | number; onChange: (amount: string) => void }) {
  const name = data.statuses.get(status)?.name ?? status;
  return (
    <div className="carried-atk edit-tiles" title={`The ${name} ${from} charged in the previous round. Its artifact starts this battle with part of it.`}>
      <StatTile
        icon={statusIcon(name)}
        label={`Last ${name}`}
        value={
          <span className="carried-value">
            <AbbrevInput label={`${name} charged last round`} value={value} onCommit={onChange} width={72} />
          </span>
        }
      />
    </div>
  );
}
