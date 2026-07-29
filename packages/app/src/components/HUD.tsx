import { useEffect, useRef, useState } from 'react';
import { ProunEngine, SPAWN, ALTITUDE_MAX } from '@proun/engine';

interface HUDProps {
  engine: ProunEngine | null;
}

export function HUD({ engine }: HUDProps) {
  const [altitude, setAltitude] = useState(0);
  const [won, setWon] = useState(false);
  const [climbSecs, setClimbSecs] = useState(0);
  const [peerPilot, setPeerPilot] = useState<{ name: string; distM: number; angleDeg: number } | null>(null);
  const rafRef = useRef<number>(0);

  useEffect(() => {
    if (!engine) return;

    const tick = () => {
      setAltitude(Math.round(Math.max(0, (SPAWN.y - engine.player.y) / 10)));
      setWon(engine.won);
      if (engine.won) setClimbSecs(Math.round(engine.climbSeconds()));

      if (engine.netPlayers && engine.netPlayers.length > 0) {
        let bestDist = Infinity;
        let bestNp: any = null;
        for (const np of engine.netPlayers) {
          if (!np || typeof np.x !== 'number' || typeof np.y !== 'number' || isNaN(np.x) || isNaN(np.y)) continue;
          const dx = np.x - engine.player.x;
          const dy = np.y - engine.player.y;
          const d = Math.hypot(dx, dy);
          if (d < bestDist) {
            bestDist = d;
            bestNp = { ...np, dx, dy, dist: d };
          }
        }
        if (bestNp) {
          const angleDeg = Math.round((Math.atan2(bestNp.dy, bestNp.dx) * 180 / Math.PI + 360) % 360);
          setPeerPilot({
            name: bestNp.name || bestNp.id,
            distM: Math.round(bestNp.dist / 10),
            angleDeg
          });
        } else {
          setPeerPilot(null);
        }
      } else {
        setPeerPilot(null);
      }

      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);

    return () => cancelAnimationFrame(rafRef.current);
  }, [engine]);

  if (!engine) return null;

  return (
    <div style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, pointerEvents: 'none' }}>
      {/* Connected Controllers Badges (SLOT 1–4) */}
      <div style={{
        position: 'absolute',
        top: '20px',
        left: '26px',
        display: 'flex',
        alignItems: 'center',
        gap: '8px',
        pointerEvents: 'auto'
      }}>
        {engine.slots && engine.slots.map(s => {
          const slotColor = engine ? engine.getLevelConfig().palette.energyColors[(s.num - 1) % 4] : s.color;
          return (
            <div key={s.slotId} style={{
              background: s.active ? 'rgba(30,27,22,0.88)' : 'rgba(30,27,22,0.35)',
              color: '#E7DFCC',
              padding: '5px 12px',
              borderRadius: '16px',
              fontSize: '11px',
              fontWeight: '900',
              letterSpacing: '1px',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              boxShadow: '0 4px 10px rgba(0,0,0,0.15)',
              opacity: s.active ? 1 : 0.6
            }}>
              <span style={{
                width: '8px',
                height: '8px',
                borderRadius: '50%',
                backgroundColor: s.connected ? '#4CAF50' : slotColor
              }} />
              <span>{s.name}</span>
            </div>
          );
        })}
      </div>

      {/* Tanks for all active local players */}
      <div style={{ position: 'absolute', bottom: '26px', left: '26px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
        {engine.slots && engine.slots.filter(s => s.active).map(s => {
          const slotColor = engine ? engine.getLevelConfig().palette.energyColors[(s.num - 1) % 4] : s.color;
          return (
            <div key={s.slotId} style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <div style={{ fontSize: '10px', fontWeight: '900', color: slotColor, width: '56px', letterSpacing: '1px' }}>
                {s.name}
              </div>
              <div style={{ display: 'flex', gap: '8px' }}>
                {s.tanks.map((fill, i) => {
                  const maxCap = (s as any).isOrbitMerged ? 24 : 12;
                  const clampedFrac = Math.max(0, Math.min(1, (fill || 0) / maxCap));
                  const energyCol = (engine ? engine.getLevelConfig().palette.energyColors : ['#BF3B2B', '#1E1B16', '#C99B3F', '#3F5666'])[i];
                  return (
                    <div key={i} style={{ width: '8px', height: '36px', border: `1px solid ${slotColor}`, position: 'relative', borderRadius: '1px', overflow: 'hidden' }}>
                      <div style={{
                        position: 'absolute', bottom: 0, left: 0, right: 0,
                        height: `${clampedFrac * 100}%`,
                        backgroundColor: energyCol,
                        transition: 'height 0.15s ease-out'
                      }} />
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      </div>

      {/* Peer Pilot Co-op Compass */}
      {peerPilot && (
        <div style={{
          position: 'absolute',
          top: '20px',
          left: '50%',
          transform: 'translateX(-50%)',
          background: 'rgba(30,27,22,0.88)',
          color: '#E7DFCC',
          padding: '6px 16px',
          borderRadius: '20px',
          fontSize: '12px',
          fontWeight: 'bold',
          letterSpacing: '1px',
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          boxShadow: '0 4px 12px rgba(0,0,0,0.2)'
        }}>
          <span style={{ color: '#BF3B2B' }}>🤝</span>
          <span>{peerPilot.name}</span>
          <span style={{ color: '#C99B3F' }}>({peerPilot.distM} м)</span>
          <span style={{
            display: 'inline-block',
            transform: `rotate(${peerPilot.angleDeg}deg)`,
            fontSize: '14px',
            color: '#BF3B2B'
          }}>➔</span>
        </div>
      )}

      {/* Rhythm Combo Feedback (Corner Placement - Top Left) */}
      {engine.comboFlash > 0 && (
        <div style={{
          position: 'absolute',
          top: '70px',
          left: '26px',
          color: engine.comboFeedback.includes('PON') ? (engine ? engine.getLevelConfig().palette.ochre : '#C99B3F') : (engine ? engine.getLevelConfig().palette.red : '#BF3B2B'),
          fontSize: engine.comboFeedback.includes('REZONANCE') ? '16px' : '20px',
          fontWeight: '900',
          letterSpacing: '2px',
          padding: '6px 14px',
          background: 'rgba(242,235,217,0.92)',
          border: '2px solid ' + (engine.comboFeedback.includes('PON') ? (engine ? engine.getLevelConfig().palette.ochre : '#C99B3F') : (engine ? engine.getLevelConfig().palette.red : '#BF3B2B')),
          borderRadius: '6px',
          boxShadow: '0 4px 14px rgba(0,0,0,0.12)',
          transition: 'all 0.1s ease-out',
          textAlign: 'left'
        }}>
          {engine.comboFeedback}
        </div>
      )}

      {/* Vertical Altimeter Scale (Высотомер) */}
      <div style={{
        position: 'absolute',
        top: '80px',
        bottom: '80px',
        right: '24px',
        width: '28px',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'space-between',
        pointerEvents: 'none'
      }}>
        {/* Top Label (Summit) */}
        <div style={{ fontSize: '10px', fontWeight: '900', color: engine ? engine.getLevelConfig().palette.red : '#BF3B2B', letterSpacing: '1px' }}>
          {ALTITUDE_MAX}m
        </div>

        {/* Vertical Scale Bar Track */}
        <div style={{
          flex: 1,
          width: '6px',
          background: 'rgba(30,27,22,0.15)',
          borderRadius: '3px',
          position: 'relative',
          margin: '8px 0',
          border: '1px solid rgba(30,27,22,0.3)'
        }}>
          {/* Player Height Marker */}
          <div style={{
            position: 'absolute',
            left: '-6px',
            right: '-6px',
            height: '8px',
            background: engine ? engine.getLevelConfig().palette.red : '#BF3B2B',
            borderRadius: '2px',
            bottom: `${Math.min(100, Math.max(0, (altitude / ALTITUDE_MAX) * 100))}%`,
            transform: 'translateY(50%)',
            boxShadow: '0 2px 6px ' + (engine ? engine.getLevelConfig().palette.red : '#BF3B2B') + '80'
          }} />
        </div>

        {/* Bottom Label (Start) & Altitude Readout */}
        <div style={{ fontSize: '10px', fontWeight: 'bold', color: 'rgba(30,27,22,0.7)', textAlign: 'center' }}>
          <div>{altitude}m</div>
          <div style={{ fontSize: '9px', opacity: 0.7 }}>0m</div>
        </div>
      </div>

      {/* Hint */}
      <div className="proun-hud-hint">
        WASD — тяга · J-K — ритм Patapon (J-J-J-K) · M — звук · R — заново
      </div>

      {/* Финал: вершина */}
      {won && (
        <div className="proun-overlay" style={{ pointerEvents: 'auto', cursor: 'default' }}>
          <h1>РИТУАЛ<span className="red"> ВОСХОЖДЕНИЯ</span></h1>
          <div className="sub" style={{ marginBottom: 0 }}>
            {engine.getLevelConfig().name} — ЗАВЕРШЁН
          </div>
          <div className="sub" style={{ marginTop: '12px' }}>
            время подъёма — {Math.floor(climbSecs / 60)}:{String(climbSecs % 60).padStart(2, '0')}
          </div>
          <div className="sub" style={{ marginTop: '6px', fontSize: '14px', opacity: 0.7 }}>
            высота — {ALTITUDE_MAX} м · вершина горы Арарат
          </div>
          <div style={{ marginTop: '24px', display: 'flex', flexDirection: 'column', gap: '10px', alignItems: 'center' }}>
            <button
              onClick={() => { engine.nextLevel(); setWon(false); }}
              style={{
                background: '#BF3B2B',
                color: '#FFF',
                border: 'none',
                padding: '12px 24px',
                fontSize: '14px',
                fontWeight: '900',
                borderRadius: '6px',
                cursor: 'pointer',
                letterSpacing: '1px',
                boxShadow: '0 4px 15px rgba(191,59,43,0.4)'
              }}
            >
              🚀 ПЕРЕЙТИ НА СЛЕДУЮЩИЙ УРОВЕНЬ →
            </button>
            <div className="start" style={{ fontSize: '12px', opacity: 0.7 }}>
              R — начать заново этот уровень
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

