import React, { useEffect, useRef } from "react";
import { Animated, Easing, StyleSheet, View } from "react-native";
import Svg, { Path, Circle } from "react-native-svg";

interface SplashAnimationProps {
  onComplete: () => void;
}

const AnimatedPath = Animated.createAnimatedComponent(Path);
const AnimatedCircle = Animated.createAnimatedComponent(Circle);

// Approximate total length of the W path in the 512×440 viewBox:
// M32,24→L144,416 ≈ 408  |  L144,416→L256,168 ≈ 272
// L256,168→L368,416 ≈ 272 |  L368,416→L480,24 ≈ 408  → total ≈ 1360
const W_PATH_LENGTH = 1400;

export default function SplashAnimation({ onComplete }: SplashAnimationProps) {
  const containerOpacity = useRef(new Animated.Value(1)).current;

  const blobTopOpacity = useRef(new Animated.Value(0)).current;
  const blobBottomOpacity = useRef(new Animated.Value(0)).current;

  // W stroke-dashoffset: 1400 (hidden) → 0 (fully revealed)
  const strokeDashOffset = useRef(new Animated.Value(W_PATH_LENGTH)).current;
  const wOpacity = useRef(new Animated.Value(0)).current;

  // Blush accent dot
  const dotScale = useRef(new Animated.Value(0)).current;
  const dotOpacity = useRef(new Animated.Value(0)).current;

  const taglineOpacity = useRef(new Animated.Value(0)).current;

  const line1ScaleX = useRef(new Animated.Value(0)).current;
  const line2ScaleX = useRef(new Animated.Value(0)).current;

  const dotsOpacity = useRef(new Animated.Value(0)).current;
  const dot1Pulse = useRef(new Animated.Value(0.4)).current;
  const dot2Pulse = useRef(new Animated.Value(0.4)).current;
  const dot3Pulse = useRef(new Animated.Value(0.4)).current;

  const dotPulseLoopRef = useRef<Animated.CompositeAnimation | null>(null);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const easeOut = Easing.out(Easing.cubic);
    const spring = Easing.out(Easing.back(1.6));

    const timing = (
      value: Animated.Value,
      toValue: number,
      duration: number,
      delay = 0,
      easing = easeOut
    ) =>
      Animated.timing(value, {
        toValue,
        duration,
        delay,
        easing,
        useNativeDriver: true,
      });

    const makePulse = (dot: Animated.Value, staggerDelay: number) =>
      Animated.loop(
        Animated.sequence([
          timing(dot, 1, 280, staggerDelay, Easing.inOut(Easing.ease)),
          timing(dot, 0.4, 280, 0, Easing.inOut(Easing.ease)),
        ])
      );

    const mainSequence = Animated.sequence([
      // 1. Blobs fade in
      Animated.parallel([
        timing(blobTopOpacity, 1, 300, 0),
        timing(blobBottomOpacity, 1, 300, 80),
      ]),
      // 2. W stroke-dashoffset reveal (draw the lettermark)
      Animated.parallel([
        timing(wOpacity, 1, 80, 0),
        timing(strokeDashOffset, 0, 700, 0, Easing.inOut(Easing.cubic)),
      ]),
      // 3. Blush accent dot bounces in
      Animated.parallel([
        timing(dotOpacity, 1, 120, 0),
        timing(dotScale, 1, 300, 0, spring),
      ]),
      // 4. Tagline + lines
      timing(taglineOpacity, 1, 250, 0),
      Animated.parallel([
        timing(line1ScaleX, 1, 250, 0),
        timing(line2ScaleX, 1, 250, 60),
      ]),
      // 5. Pulsing dots
      timing(dotsOpacity, 1, 200, 0),
    ]);

    mainSequence.start(() => {
      const pulseLoop = Animated.parallel([
        makePulse(dot1Pulse, 0),
        makePulse(dot2Pulse, 150),
        makePulse(dot3Pulse, 300),
      ]);
      dotPulseLoopRef.current = pulseLoop;
      pulseLoop.start();

      timeoutRef.current = setTimeout(() => {
        if (dotPulseLoopRef.current) {
          dotPulseLoopRef.current.stop();
        }
        Animated.timing(containerOpacity, {
          toValue: 0,
          duration: 300,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }).start(() => {
          onComplete();
        });
      }, 500);
    });

    return () => {
      if (dotPulseLoopRef.current) {
        dotPulseLoopRef.current.stop();
      }
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
      }
    };
  }, []);

  return (
    <Animated.View style={[styles.container, { opacity: containerOpacity }]}>
      <Animated.View style={[styles.blobTop, { opacity: blobTopOpacity }]} />
      <Animated.View style={[styles.blobBottom, { opacity: blobBottomOpacity }]} />

      <View style={styles.centerContent}>
        <View style={styles.markContainer}>
          <Animated.View style={{ opacity: wOpacity }}>
            <Svg width={160} height={138} viewBox="0 0 512 440">
              <AnimatedPath
                d="M32 24 L144 416 L256 168 L368 416 L480 24"
                stroke="white"
                strokeWidth={64}
                strokeLinecap="round"
                strokeLinejoin="round"
                fill="none"
                strokeDasharray={W_PATH_LENGTH}
                strokeDashoffset={strokeDashOffset}
              />
            </Svg>
          </Animated.View>

          {/* Blush accent dot at the top centre of the W */}
          <Animated.View
            style={[
              styles.accentDot,
              {
                opacity: dotOpacity,
                transform: [{ scale: dotScale }],
              },
            ]}
          />
        </View>

        <Animated.Text style={[styles.tagline, { opacity: taglineOpacity }]}>
          KNOW THE GAME. OWN THE CONVERSATION.
        </Animated.Text>
      </View>

      <View style={styles.linesContainer}>
        <View style={[styles.lineWrapper, styles.lineIndigoWrapper]}>
          <Animated.View
            style={[styles.line, styles.lineIndigo, { transform: [{ scaleX: line2ScaleX }] }]}
          />
        </View>
        <View style={[styles.lineWrapper, styles.lineCoralWrapper]}>
          <Animated.View
            style={[styles.line, styles.lineCoral, { transform: [{ scaleX: line1ScaleX }] }]}
          />
        </View>
      </View>

      <Animated.View style={[styles.dotsContainer, { opacity: dotsOpacity }]}>
        <Animated.View style={[styles.dot, { opacity: dot1Pulse }]} />
        <Animated.View style={[styles.dot, { opacity: dot2Pulse }]} />
        <Animated.View style={[styles.dot, { opacity: dot3Pulse }]} />
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "#1A1A2E",
    alignItems: "center",
    justifyContent: "center",
    zIndex: 100,
  },
  blobTop: {
    position: "absolute",
    top: -80,
    left: -80,
    width: 320,
    height: 320,
    borderRadius: 9999,
    backgroundColor: "rgba(63,50,120,0.30)",
  },
  blobBottom: {
    position: "absolute",
    bottom: -60,
    right: -60,
    width: 280,
    height: 280,
    borderRadius: 9999,
    backgroundColor: "rgba(255,107,79,0.22)",
  },
  centerContent: {
    alignItems: "center",
    gap: 24,
    flex: 1,
    justifyContent: "center",
  },
  markContainer: {
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
  },
  accentDot: {
    position: "absolute",
    top: -6,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: "#FFCAB8",
  },
  tagline: {
    color: "rgba(90,75,168,0.9)",
    fontSize: 10,
    fontFamily: "Inter_400Regular",
    letterSpacing: 2.5,
    textAlign: "center",
    paddingHorizontal: 20,
  },
  linesContainer: {
    width: "100%",
    paddingHorizontal: 32,
    gap: 6,
    marginBottom: 48,
  },
  lineWrapper: {
    overflow: "hidden",
    height: 2,
  },
  lineCoralWrapper: {
    width: "70%",
  },
  lineIndigoWrapper: {
    width: "45%",
  },
  line: {
    height: 2,
    borderRadius: 1,
    width: "100%",
  },
  lineCoral: {
    backgroundColor: "#FF6B4F",
  },
  lineIndigo: {
    backgroundColor: "#3F3278",
  },
  dotsContainer: {
    flexDirection: "row",
    gap: 8,
    marginBottom: 48,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: "rgba(255,255,255,0.85)",
  },
});
