import React from "react";
import { AbsoluteFill, Audio, Easing, Img, interpolate, Sequence, staticFile, useCurrentFrame } from "remotion";
import { loadFont } from "@remotion/google-fonts/IBMPlexSans";
import { loadFont as loadArabic } from "@remotion/google-fonts/IBMPlexSansArabic";
import { loadFont as loadMono } from "@remotion/google-fonts/IBMPlexMono";
import data from "./data.json";

const { fontFamily } = loadFont("normal", { weights: ["400", "500", "600", "700"], subsets: ["latin"] });
const { fontFamily: arabic } = loadArabic("normal", { weights: ["600"], subsets: ["arabic"] });
const { fontFamily: mono } = loadMono("normal", { weights: ["400", "500"], subsets: ["latin"] });

// Brand: ink, paper, amber (same as the logo, banner and public site)
const C = { bg: "#0E2227", ink: "#12343B", paper: "#F4EFE6", dim: "#9FB3B1", amber: "#E8A23A", red: "#E5675C", green: "#6CC08B" };

type Rect = [number, number, number, number];
type Line = { text: string; src: string; from: number; dur: number; image?: string | null; focus?: Rect | null };
type Scene = { n: number; kind: string; image: string | null; duration: number; lines: Line[] };
const scenes = data.scenes as unknown as Scene[];

const clamp = { extrapolateLeft: "clamp" as const, extrapolateRight: "clamp" as const };
const fade = (f: number, a: number, len = 10) => interpolate(f, [a, a + len], [0, 1], clamp);
const ease = Easing.inOut(Easing.cubic);

// The screenshot viewport
const VW = 2133, VH = 1200, VX = 213, VY = 30;
const FULL: Rect = [0, 0, 1, 1];

/** Scale and offset that show rect r (fractions of the image) in the viewport, never past the image edges. */
function view(r: Rect) {
  const s = Math.max(1, Math.min(2.1, 1 / Math.max(r[2] - r[0], r[3] - r[1])));
  const cx = (r[0] + r[2]) / 2, cy = (r[1] + r[3]) / 2;
  let tx = VW / 2 - cx * VW * s, ty = VH / 2 - cy * VH * s;
  tx = Math.min(0, Math.max(VW - VW * s, tx));
  ty = Math.min(0, Math.max(VH - VH * s, ty));
  return { s, tx, ty };
}

/** Camera path: full view, then each focus rect starting at the given frames, 26-frame eased moves. */
function camera(f: number, keys: { at: number; r: Rect }[]) {
  let cur = view(FULL);
  for (const k of keys) {
    const next = view(k.r);
    const p = interpolate(f, [k.at, k.at + 26], [0, 1], { ...clamp, easing: ease });
    cur = { s: cur.s + (next.s - cur.s) * p, tx: cur.tx + (next.tx - cur.tx) * p, ty: cur.ty + (next.ty - cur.ty) * p };
  }
  return cur;
}

const Shot: React.FC<{ img: string; from: number; to: number; keys: { at: number; r: Rect }[] }> = ({ img, from, to, keys }) => {
  const f = useCurrentFrame();
  const o = Math.min(fade(f, from, 12), interpolate(f, [to - 10, to], [1, 0], clamp));
  const c = camera(f, keys);
  return (
    <div style={{ position: "absolute", left: VX, top: VY, width: VW, height: VH, opacity: o, borderRadius: 20, overflow: "hidden",
      boxShadow: "0 24px 90px rgba(0,0,0,0.55)", border: "2px solid #24464D", background: "white" }}>
      <Img src={staticFile(`img/${img}.png`)} style={{ position: "absolute", left: 0, top: 0, width: VW, height: VH,
        transformOrigin: "0 0", transform: `translate(${c.tx}px, ${c.ty}px) scale(${c.s})` }} />
    </div>
  );
};

const Captions: React.FC<{ lines: Line[] }> = ({ lines }) => {
  const f = useCurrentFrame();
  const line = [...lines].reverse().find((l) => f >= l.from - 4);
  if (!line) return null;
  const end = line.from + line.dur + 8;
  const o = Math.min(fade(f, line.from - 4, 6), interpolate(f, [end, end + 6], [1, 0], clamp));
  return (
    <div style={{ position: "absolute", left: 0, right: 0, top: 1244, height: 190, display: "flex", alignItems: "center", justifyContent: "center", opacity: o }}>
      <div style={{ maxWidth: 2250, textAlign: "center", fontFamily, fontSize: 46, lineHeight: 1.3, color: C.paper, fontWeight: 500 }}>{line.text}</div>
    </div>
  );
};

const Blurred: React.FC<{ img: string; dur: number }> = ({ img, dur }) => (
  <div style={{ position: "absolute", inset: 0, opacity: 0.12, filter: "blur(8px)" }}>
    <Shot img={img} from={0} to={dur + 20} keys={[]} />
  </div>
);

const Hook: React.FC<{ s: Scene }> = ({ s }) => {
  const f = useCurrentFrame();
  const second = s.lines[1]?.from ?? s.duration;
  return (
    <AbsoluteFill>
      <Blurred img={s.image || "panel-clocks"} dur={s.duration} />
      <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", flexDirection: "column", paddingBottom: 200 }}>
        <div style={{ opacity: Math.min(fade(f, 6, 14), interpolate(f, [second - 10, second], [1, 0.35], clamp)), textAlign: "center" }}>
          <div style={{ fontFamily: mono, fontSize: 210, color: C.amber, fontWeight: 500, letterSpacing: -4 }}>EUR 475,000</div>
          <div style={{ fontFamily, fontSize: 70, color: C.paper, marginTop: 6 }}>for notifying <span style={{ color: C.red, fontWeight: 700 }}>22 days late</span></div>
          <div style={{ fontFamily, fontSize: 40, color: C.dim, marginTop: 22 }}>Booking.com, Dutch Data Protection Authority, decision of 10 December 2020</div>
        </div>
        <div style={{ position: "absolute", top: 960, display: "flex", gap: 60, opacity: fade(f, second + 6, 12) }}>
          {[["Saudi PDPL", "72:00:00"], ["EU GDPR", "72:00:00"], ["UAE PDPL", "per regulations"]].map(([law, t], i) => (
            <div key={i} style={{ background: "rgba(18,52,59,0.95)", border: `3px solid ${C.amber}`, borderRadius: 24, padding: "22px 44px", textAlign: "center",
              opacity: fade(f, second + 10 + i * 10, 10) }}>
              <div style={{ fontFamily, fontSize: 40, color: C.paper, fontWeight: 600 }}>{law}</div>
              <div style={{ fontFamily: mono, fontSize: 64, color: C.amber, marginTop: 6 }}>{t}</div>
            </div>
          ))}
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

const Brand: React.FC<{ s: Scene; close?: boolean }> = ({ s, close }) => {
  const f = useCurrentFrame();
  return (
    <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", flexDirection: "column", paddingBottom: 170, opacity: fade(f, 0, 16) }}>
      <Img src={staticFile("img/logo.png")} style={{ width: 230, height: 230, borderRadius: 40 }} />
      <div style={{ fontFamily: arabic, fontSize: 84, color: C.amber, marginTop: 34, lineHeight: 1.1 }}>أمانة</div>
      <div style={{ fontFamily, fontSize: 118, fontWeight: 700, color: C.paper, marginTop: 8 }}>Amanah Breach Clock</div>
      <div style={{ fontFamily, fontSize: 52, color: C.dim, marginTop: 18 }}>Every privacy deadline, the moment the incident starts</div>
      <div style={{ fontFamily, fontSize: 40, color: C.paper, marginTop: 46, opacity: fade(f, 30, 14) }}>
        Jira · Confluence · Rovo agent · MCP tools · Runs on Atlassian
      </div>
      {close ? (
        <div style={{ fontFamily, fontSize: 36, color: C.dim, marginTop: 40, opacity: fade(f, 60, 14) }}>
          Free · MIT licence · Engineering aid, not legal advice
        </div>
      ) : null}
    </AbsoluteFill>
  );
};

const PROOF: [string, string][] = [
  ["53 of 53", "deadline rules checked word for word against the law"],
  ["49 of 51", "real cases reproduced (rulings and filings)"],
  ["5,471", "automated tests pass (5,345 engine, 126 app)"],
];

const Proof: React.FC<{ s: Scene }> = ({ s }) => {
  const f = useCurrentFrame();
  const at = [s.lines[0].from, s.lines[1].from, s.lines[1].from + 80];
  return (
    <AbsoluteFill>
      <Blurred img={s.image || "panel-clocks"} dur={s.duration} />
      <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", flexDirection: "column", gap: 44, paddingBottom: 200 }}>
        {PROOF.map(([big, small], i) => {
          const o = fade(f, at[i] + 4, 10);
          const y = interpolate(f, [at[i] + 4, at[i] + 18], [30, 0], { ...clamp, easing: Easing.out(Easing.cubic) });
          return (
            <div key={i} style={{ opacity: o, transform: `translateY(${y}px)`, display: "flex", alignItems: "baseline", gap: 44, width: 2300 }}>
              <div style={{ fontFamily: mono, fontSize: 120, color: C.green, fontWeight: 500, width: 760, textAlign: "right" }}>{big}</div>
              <div style={{ fontFamily, fontSize: 52, color: C.paper, whiteSpace: "nowrap" }}>{small}</div>
            </div>
          );
        })}
        <div style={{ fontFamily, fontSize: 46, color: C.amber, marginTop: 20, opacity: fade(f, s.lines[1].from + 120, 12) }}>
          Every legal outcome: a deterministic engine. The AI agent only calls it.
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

/** Consecutive lines with the same image form one segment; the camera moves at each line start. */
function segments(s: Scene) {
  const segs: { img: string; from: number; to: number; keys: { at: number; r: Rect }[] }[] = [];
  s.lines.forEach((l, i) => {
    const img = l.image || segs[segs.length - 1]?.img || s.image || "panel-clocks";
    const at = i === 0 ? 0 : l.from - 8;
    const last = segs[segs.length - 1];
    if (!last || last.img !== img) {
      if (last) last.to = at + 10;
      segs.push({ img, from: at, to: s.duration + 20, keys: [] });
    }
    if (l.focus) segs[segs.length - 1].keys.push({ at: i === 0 ? 12 : l.from + 2, r: l.focus as Rect });
  });
  return segs;
}

const DemoTag: React.FC = () => (
  <div style={{ position: "absolute", right: 216, top: 1400, fontFamily, fontSize: 24, color: C.dim }}>Demo site · fictional incidents</div>
);

const SceneView: React.FC<{ s: Scene }> = ({ s }) => {
  return (
    <AbsoluteFill style={{ background: C.bg }}>
      {s.kind === "hook" ? <Hook s={s} /> : null}
      {s.kind === "title" ? <Brand s={s} /> : null}
      {s.kind === "close" ? <Brand s={s} close /> : null}
      {s.kind === "proof" ? <Proof s={s} /> : null}
      {s.kind === "shot" ? segments(s).map((g, i) => <Shot key={i} img={g.img} from={g.from} to={g.to} keys={g.keys} />) : null}
      {s.kind === "shot" ? <DemoTag /> : null}
      {s.lines.map((l, i) => (
        <Sequence key={i} from={l.from} durationInFrames={l.dur + 2}>
          <Audio src={staticFile(l.src)} />
        </Sequence>
      ))}
      <Captions lines={s.lines} />
    </AbsoluteFill>
  );
};

export const BreachClockVideo: React.FC = () => {
  let at = 0;
  return (
    <AbsoluteFill style={{ background: C.bg }}>
      {scenes.map((s) => {
        const from = at;
        at += s.duration;
        return (
          <Sequence key={s.n} from={from} durationInFrames={s.duration}>
            <SceneView s={s} />
          </Sequence>
        );
      })}
    </AbsoluteFill>
  );
};
