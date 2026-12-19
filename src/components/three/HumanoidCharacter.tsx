'use client';

import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { useGLTF, useAnimations } from '@react-three/drei';
import { SkeletonUtils } from 'three-stdlib';
import * as THREE from 'three';

export type CharacterAnimState = 'idle' | 'speaking' | 'listening' | 'distressed' | 'examining';

interface HumanoidCharacterProps {
  glbUrl?: string;
  position: [number, number, number];
  rotation?: [number, number, number];
  scale?: number;
  primaryColor: string;
  accentColor: string;
  animState: CharacterAnimState;
  audioLevel?: number; // 0..1 amplitude for duration/amplitude-driven speaking animation
  seated?: boolean;
}

export function HumanoidCharacter({
  glbUrl = '/models/humanoid_base.glb',
  position,
  rotation = [0, 0, 0],
  scale = 1,
  primaryColor,
  accentColor,
  animState,
  audioLevel = 0,
  seated = false,
}: HumanoidCharacterProps) {
  const groupRef = useRef<THREE.Group>(null);
  const { scene, animations } = useGLTF(glbUrl);

  // Clone skeleton cleanly so Doctor and Patient have independent bones
  const clonedScene = useMemo(() => {
    const clone = SkeletonUtils.clone(scene);
    clone.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        if (mesh.material) {
          const mat = (mesh.material as THREE.MeshStandardMaterial).clone();
          if (mesh.name.toLowerCase().includes('joint')) {
            mat.color.set(accentColor);
            mat.roughness = 0.45;
          } else {
            mat.color.set(primaryColor);
            mat.roughness = 0.55;
            mat.metalness = 0.08;
          }
          mesh.material = mat;
        }
      }
    });
    return clone;
  }, [scene, primaryColor, accentColor]);

  const { actions, names } = useAnimations(animations, groupRef);

  useEffect(() => {
    if (!actions || names.length === 0) return;
    // Map semantic state to available skeletal clips in Xbot/Mixamo GLB
    const findClip = (candidates: string[]) =>
      names.find((n) => candidates.some((c) => n.toLowerCase().includes(c))) || names[0];

    let targetName = findClip(['idle']);
    if (animState === 'speaking') targetName = findClip(['agree', 'idle']);
    else if (animState === 'distressed') targetName = findClip(['sad', 'idle']);
    else if (animState === 'examining') targetName = findClip(['walk', 'idle']);

    const nextAction = actions[targetName];
    if (!nextAction) return;

    Object.values(actions).forEach((act) => {
      if (act && act !== nextAction && act.isRunning()) {
        act.fadeOut(0.3);
      }
    });
    nextAction.reset().fadeIn(0.3).play();
  }, [actions, names, animState]);

  // Subtle natural breathing, head micro-motion, and amplitude-driven speaking gesture
  useFrame(({ clock }) => {
    if (!groupRef.current) return;
    const t = clock.getElapsedTime();

    const headBone =
      groupRef.current.getObjectByName('mixamorigHead') ||
      groupRef.current.getObjectByName('Head');
    const spineBone =
      groupRef.current.getObjectByName('mixamorigSpine1') ||
      groupRef.current.getObjectByName('Spine1');

    if (spineBone) {
      spineBone.rotation.x = Math.sin(t * 1.6) * 0.025 + (seated ? 0.08 : 0);
    }
    if (headBone) {
      const speakBoost = animState === 'speaking' ? 0.06 + audioLevel * 0.12 : 0;
      headBone.rotation.y = Math.sin(t * 0.9) * 0.06;
      headBone.rotation.x = Math.sin(t * (animState === 'speaking' ? 6.5 : 1.2)) * (0.02 + speakBoost);
    }
  });

  // Slight vertical adjustment when seated in consultation chair
  const yOffset = seated ? position[1] - 0.35 : position[1];

  return (
    <group
      ref={groupRef}
      position={[position[0], yOffset, position[2]]}
      rotation={rotation}
      scale={scale}
    >
      <primitive object={clonedScene} />
    </group>
  );
}

useGLTF.preload('/models/humanoid_base.glb');
