'use client';

import React, { useRef } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { OrbitControls, RoundedBox, Html } from '@react-three/drei';
import * as THREE from 'three';

interface ClinicScene3DProps {
  mode: 'standard' | 'emergency' | 'night_shift' | 'daily_challenge';
  patientName?: string;
  vitals?: { bp: string; hr: string; spo2: string };
  treated?: boolean;
}

function PatientAvatar({
  mode,
  treated,
}: {
  mode: ClinicScene3DProps['mode'];
  treated?: boolean;
}) {
  const chestRef = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => {
    if (chestRef.current) {
      const speed = mode === 'emergency' ? 4.5 : 2.0;
      const scale = 1 + Math.sin(clock.getElapsedTime() * speed) * 0.035;
      chestRef.current.scale.set(1, scale, 1);
    }
  });

  const gownColor = treated ? '#10b981' : mode === 'emergency' ? '#ef4444' : '#38bdf8';

  return (
    <group position={[0, 0.85, 0]}>
      {/* Head */}
      <mesh position={[0, 0.72, -0.55]}>
        <sphereGeometry args={[0.2, 24, 24]} />
        <meshStandardMaterial color="#f1c27d" roughness={0.6} />
      </mesh>
      {/* Torso */}
      <mesh ref={chestRef} position={[0, 0.45, -0.05]}>
        <boxGeometry args={[0.48, 0.25, 0.72]} />
        <meshStandardMaterial color={gownColor} roughness={0.5} />
      </mesh>
      {/* Legs */}
      <mesh position={[-0.13, 0.35, 0.62]}>
        <boxGeometry args={[0.18, 0.16, 0.65]} />
        <meshStandardMaterial color="#334155" roughness={0.7} />
      </mesh>
      <mesh position={[0.13, 0.35, 0.62]}>
        <boxGeometry args={[0.18, 0.16, 0.65]} />
        <meshStandardMaterial color="#334155" roughness={0.7} />
      </mesh>
    </group>
  );
}

function VitalsMonitor({
  mode,
  vitals,
}: {
  mode: ClinicScene3DProps['mode'];
  vitals?: { bp: string; hr: string; spo2: string };
}) {
  const screenColor = mode === 'emergency' ? '#ef4444' : '#10b981';

  return (
    <group position={[1.35, 1.35, -0.5]}>
      {/* Stand */}
      <mesh position={[0, -0.65, 0]}>
        <cylinderGeometry args={[0.04, 0.06, 1.2, 16]} />
        <meshStandardMaterial color="#475569" metalness={0.6} roughness={0.3} />
      </mesh>
      {/* Monitor Body */}
      <RoundedBox args={[0.65, 0.45, 0.12]} radius={0.03}>
        <meshStandardMaterial color="#1e293b" roughness={0.4} />
      </RoundedBox>
      {/* Glowing Screen */}
      <mesh position={[0, 0, 0.065]}>
        <planeGeometry args={[0.56, 0.36]} />
        <meshStandardMaterial
          color="#020617"
          emissive={screenColor}
          emissiveIntensity={0.25}
        />
      </mesh>
      {vitals && (
        <Html position={[0, 0.36, 0]} center distanceFactor={6}>
          <div className="px-2.5 py-1 rounded-lg bg-slate-950/90 border border-slate-700 text-[10px] text-emerald-300 whitespace-nowrap shadow-lg">
            HR {vitals.hr} • BP {vitals.bp} • SpO₂ {vitals.spo2}
          </div>
        </Html>
      )}
    </group>
  );
}

export function ClinicScene3D({
  mode,
  patientName,
  vitals,
  treated,
}: ClinicScene3DProps) {
  const isNight = mode === 'night_shift';
  const isEmergency = mode === 'emergency';

  return (
    <div className="relative w-full h-[340px] rounded-2xl overflow-hidden border border-slate-800 bg-slate-950">
      <Canvas camera={{ position: [2.8, 2.5, 3.2], fov: 45 }} shadows>
        <color attach="background" args={[isNight ? '#020617' : '#0f172a']} />
        <ambientLight intensity={isNight ? 0.35 : 0.75} />
        <directionalLight
          position={[4, 6, 4]}
          intensity={isNight ? 0.6 : 1.1}
          castShadow
        />
        {isEmergency && (
          <pointLight position={[0, 3, 0]} color="#ef4444" intensity={1.8} distance={8} />
        )}

        {/* Clinic Floor */}
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]} receiveShadow>
          <planeGeometry args={[10, 10]} />
          <meshStandardMaterial color={isNight ? '#0f172a' : '#1e293b'} roughness={0.8} />
        </mesh>

        {/* Back Wall */}
        <mesh position={[0, 2, -2.2]}>
          <planeGeometry args={[10, 4]} />
          <meshStandardMaterial color="#162032" roughness={0.9} />
        </mesh>

        {/* Examination Bed */}
        <group position={[0, 0.45, 0.1]}>
          <RoundedBox args={[0.95, 0.2, 2.1]} radius={0.04}>
            <meshStandardMaterial color="#334155" roughness={0.5} />
          </RoundedBox>
          <mesh position={[-0.38, -0.25, -0.85]}>
            <cylinderGeometry args={[0.04, 0.04, 0.45]} />
            <meshStandardMaterial color="#94a3b8" metalness={0.7} />
          </mesh>
          <mesh position={[0.38, -0.25, -0.85]}>
            <cylinderGeometry args={[0.04, 0.04, 0.45]} />
            <meshStandardMaterial color="#94a3b8" metalness={0.7} />
          </mesh>
          <mesh position={[-0.38, -0.25, 0.85]}>
            <cylinderGeometry args={[0.04, 0.04, 0.45]} />
            <meshStandardMaterial color="#94a3b8" metalness={0.7} />
          </mesh>
          <mesh position={[0.38, -0.25, 0.85]}>
            <cylinderGeometry args={[0.04, 0.04, 0.45]} />
            <meshStandardMaterial color="#94a3b8" metalness={0.7} />
          </mesh>
        </group>

        {/* Medicine Cabinet */}
        <group position={[-1.6, 1.15, -1.7]}>
          <RoundedBox args={[0.9, 1.4, 0.35]} radius={0.03}>
            <meshStandardMaterial color="#0f766e" roughness={0.4} />
          </RoundedBox>
          <mesh position={[0, 0.25, 0.18]}>
            <boxGeometry args={[0.6, 0.08, 0.02]} />
            <meshStandardMaterial color="#e2e8f0" />
          </mesh>
          <mesh position={[0, 0.25, 0.18]}>
            <boxGeometry args={[0.08, 0.35, 0.02]} />
            <meshStandardMaterial color="#e2e8f0" />
          </mesh>
        </group>

        <PatientAvatar mode={mode} treated={treated} />
        <VitalsMonitor mode={mode} vitals={vitals} />

        <OrbitControls
          enablePan={false}
          minDistance={2.2}
          maxDistance={6}
          maxPolarAngle={Math.PI / 2 - 0.05}
        />
      </Canvas>

      <div className="absolute top-3 left-3 flex items-center gap-2">
        <span className="px-2.5 py-1 rounded-full bg-slate-950/85 border border-slate-700 text-xs font-medium text-teal-300">
          3D Clinic • {mode.replace('_', ' ').toUpperCase()}
        </span>
        {patientName && (
          <span className="px-2.5 py-1 rounded-full bg-slate-950/85 border border-slate-700 text-xs text-white">
            Patient: {patientName}
          </span>
        )}
      </div>
      <div className="absolute bottom-2.5 right-3 text-[11px] text-slate-400 bg-slate-950/70 px-2 py-0.5 rounded">
        Drag to rotate • Scroll to zoom
      </div>
    </div>
  );
}
