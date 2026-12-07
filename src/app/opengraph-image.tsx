import { ImageResponse } from 'next/og';

export const alt = 'Oven Xpress — Food Square, LPU Campus Kitchen';
export const size = {
  width: 1200,
  height: 630,
};
export const contentType = 'image/png';

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          background: 'linear-gradient(135deg, #18120e 0%, #2b1810 55%, #e15227 100%)',
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          padding: '64px',
          color: '#ffffff',
          fontFamily: 'sans-serif',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '14px',
            fontSize: 22,
            fontWeight: 700,
            color: '#fbbf24',
            letterSpacing: '0.12em',
          }}
        >
          FOOD SQUARE, LPU PHAGWARA • CAMPUS KITCHEN
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
          <div style={{ fontSize: 74, fontWeight: 900, lineHeight: 1.05 }}>
            Oven Xpress
          </div>
          <div style={{ fontSize: 34, fontWeight: 700, color: '#fed7aa' }}>
            Fresh Between Classes. Zero Counter Line.
          </div>
          <div style={{ fontSize: 24, color: '#f5f5f4', maxWidth: 880 }}>
            Artisanal Pizzas from ₹149 • Stuffed Garlic Breads • Crispy Veg &amp; Chicken Burgers • Student Combos • ~15-min Xpress Pickup
          </div>
        </div>

        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            borderTop: '1px solid rgba(255,255,255,0.2)',
            paddingTop: '24px',
            fontSize: 22,
            color: '#e7e5e4',
          }}
        >
          <span>100% Beef-Free Kitchen • Pure Veg Options</span>
          <span style={{ color: '#fb923c', fontWeight: 800 }}>+91 80054 97014</span>
        </div>
      </div>
    ),
    { ...size }
  );
}
