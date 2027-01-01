import { Board3D } from '../ui/Board3D';
import type { GameState } from '../types';

const noop = () => {};

/** The 3D island, read-only, for the shared screen and for remote players who want it. */
export default function Scene({ game }: { game: GameState }) {
  const total = game.lastDiceRoll ? game.lastDiceRoll[0] + game.lastDiceRoll[1] : null;
  const rolls = game.eventLog.filter((e) => e.type === 'DICE_ROLLED').length;
  return (
    <div className="hp-scene">
      <Board3D
        board={game.board}
        loading={false}
        showPorts
        showTopPips={false}
        showDebug={false}
        robberMode={false}
        animationsEnabled
        cameraCommand={null}
        onHexClick={noop}
        onVertexHover={noop}
        onPortHover={noop}
        gameOverlay={{ players: game.players, highlights: null }}
        lastRollEvent={total ? { seq: rolls, value: total } : null}
      />
    </div>
  );
}
