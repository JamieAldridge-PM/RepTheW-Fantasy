import React from "react";
import { View } from "react-native";
import Svg, { Polyline } from "react-native-svg";

export interface SparklinePoint {
  prob: number;
  recordedAt: string;
}

interface MiniSparklineProps {
  history: SparklinePoint[];
  color: string;
  width?: number;
  height?: number;
}

export function MiniSparkline({ history, color, width = 60, height = 20 }: MiniSparklineProps) {
  if (history.length < 2) {
    return <View style={{ width, height }} />;
  }

  const probs = history.map((h) => h.prob);
  const min = Math.min(...probs);
  const max = Math.max(...probs);
  const range = max - min || 1;

  const points = probs.map((p, i) => {
    const x = (i / (probs.length - 1)) * width;
    const y = height - ((p - min) / range) * (height - 2) - 1;
    return `${x},${y}`;
  });

  const pointsStr = points.join(" ");

  return (
    <Svg width={width} height={height}>
      <Polyline
        points={pointsStr}
        fill="none"
        stroke={color}
        strokeWidth={1.5}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}
