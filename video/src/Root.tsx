import React from "react";
import { Composition } from "remotion";
import { BreachClockVideo } from "./Video";
import data from "./data.json";
const total = data.scenes.reduce((n, s) => n + s.duration, 0);
export const Root: React.FC = () => (
  <Composition id="BreachClock" component={BreachClockVideo} durationInFrames={total} fps={data.fps} width={2560} height={1440} />
);
