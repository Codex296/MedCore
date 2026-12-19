'use client';

import React, { Suspense, useEffect, useState } from 'react';
import { Canvas } from '@react-three/fiber';
import { ContactShadows, Environment, OrbitControls, RoundedBox, Text } from '@react-three/drei';
import { HumanoidCharacter, type CharacterAnimState } from './HumanoidCharacter';

interface HospitalClinicSceneProps {
  doctorColor?: string;
  doctorLabCoat?: boolean;
  doctorGlbUrl?: string;
  patientGender?: string;
  patientAge?: number;
  patientGlbUrl?: string;
  patientAnimState: CharacterAnimState;
  doctorAnimState: CharacterAnimState;
  audioLevel?: number;
  cameraFocus?: 'consultation' | 'examination' | 'desk';
}

function HospitalRoom({ cameraFocus }: { cameraFocus: 'consultation' | 'examination' | 'desk' }) {
  return (
    <group>
      {/* Clean Clinical Floor */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]} receiveShadow>
        <planeGeometry args={[14, 14]} />
        <meshStandardMaterial color="#cfd8dc" roughness={0.55} metalness={0.05} />
      </mesh>

      {/* Back & Side Hospital Walls */}
      <mesh position={[0, 2.4, -3.6]} receiveShadow>
        <planeGeometry args={[14, 4.8]} />
        <meshStandardMaterial color="#e8eef2" roughness={0.85} />
      </mesh>
      <mesh position={[-4.5, 2.4, 0]} rotation={[0, Math.PI / 2, 0]} receiveShadow>
        <planeGeometry args={[10, 4.8]} />
        <meshStandardMaterial color="#dce5ea" roughness={0.85} />
      </mesh>
      <mesh position={[4.5, 2.4, 0]} rotation={[0, -Math.PI / 2, 0]} receiveShadow>
        <planeGeometry args={[10, 4.8]} />
        <meshStandardMaterial color="#dce5ea" roughness={0.85} />
      </mesh>

      {/* Accent Teal Hospital Wainscot Strip */}
      <mesh position={[0, 0.55, -3.58]}>
        <boxGeometry args={[14, 1.1, 0.03]} />
        <meshStandardMaterial color="#0f766e" roughness={0.6} />
      </mesh>

      {/* Hospital Signage */}
      <Text
        position={[0, 2.85, -3.55]}
        fontSize={0.16}
        color="#0f172a"
        anchorX="center"
        anchorY="middle"
      >
        MEDCORE HOSPITAL • CONSULTATION SUITE 04
      </Text>

      {/* Frosted Daylight Window on Left Wall */}
      <group position={[-4.46, 2.1, -0.5]} rotation={[0, Math.PI / 2, 0]}>
        <mesh>
          <planeGeometry args={[2.8, 1.7]} />
          <meshStandardMaterial
            color="#e0f2fe"
            emissive="#bae6fd"
            emissiveIntensity={0.45}
            roughness={0.2}
          />
        </mesh>
        <mesh position={[0, 0, 0.02]}>
          <boxGeometry args={[2.9, 0.06, 0.04]} />
          <meshStandardMaterial color="#475569" metalness={0.5} />
        </mesh>
      </group>

      {/* Consultation Desk */}
      <group position={[0, 0, 0.1]}>
        <RoundedBox args={[2.1, 0.07, 0.95]} position={[0, 0.76, 0]} radius={0.02} castShadow receiveShadow>
          <meshStandardMaterial color="#f8fafc" roughness={0.35} />
        </RoundedBox>
        {/* Desk Legs */}
        {[-0.95, 0.95].map((x) =>
          [-0.4, 0.4].map((z) => (
            <mesh key={`${x}-${z}`} position={[x, 0.38, z]} castShadow>
              <cylinderGeometry args={[0.03, 0.03, 0.76, 12]} />
              <meshStandardMaterial color="#64748b" metalness={0.7} roughness={0.3} />
            </mesh>
          ))
        )}
        {/* Clinical Workstation Monitor on Desk */}
        <group position={[0.62, 1.02, -0.15]} rotation={[0, -0.35, 0]}>
          <RoundedBox args={[0.52, 0.32, 0.03]} radius={0.015} castShadow>
            <meshStandardMaterial color="#0f172a" roughness={0.4} />
          </RoundedBox>
          <mesh position={[0, 0, 0.018]}>
            <planeGeometry args={[0.48, 0.28]} />
            <meshStandardMaterial color="#0284c7" emissive="#0369a1" emissiveIntensity={0.35} />
          </mesh>
          <mesh position={[0, -0.2, 0]}>
            <cylinderGeometry args={[0.025, 0.04, 0.14]} />
            <meshStandardMaterial color="#475569" metalness={0.6} />
          </mesh>
        </group>
        {/* Prescription Pad & Stethoscope Prop */}
        <mesh position={[-0.25, 0.805, 0.15]} rotation={[0, 0.15, 0]}>
          <boxGeometry args={[0.24, 0.015, 0.32]} />
          <meshStandardMaterial color="#ffffff" roughness={0.8} />
        </mesh>
      </group>

      {/* Doctor Chair & Patient Chair */}
      {[
        { pos: [-0.2, 0, -0.85] as [number, number, number], rot: 0 },
        { pos: [0.15, 0, 1.1] as [number, number, number], rot: Math.PI },
      ].map((chair, idx) => (
        <group key={idx} position={chair.pos} rotation={[0, chair.rot, 0]}>
          <RoundedBox args={[0.52, 0.08, 0.5]} position={[0, 0.46, 0]} radius={0.02} castShadow>
            <meshStandardMaterial color="#1e293b" roughness={0.6} />
          </RoundedBox>
          <RoundedBox args={[0.5, 0.55, 0.07]} position={[0, 0.76, -0.22]} radius={0.02} castShadow>
            <meshStandardMaterial color="#1e293b" roughness={0.6} />
          </RoundedBox>
          <mesh position={[0, 0.23, 0]}>
            <cylinderGeometry args={[0.03, 0.03, 0.44]} />
            <meshStandardMaterial color="#94a3b8" metalness={0.8} />
          </mesh>
        </group>
      ))}

      {/* Examination Bed (Right Side) */}
      <group position={[2.6, 0, -1.2]}>
        <RoundedBox args={[1.05, 0.18, 2.1]} position={[0, 0.56, 0]} radius={0.03} castShadow receiveShadow>
          <meshStandardMaterial color="#0d9488" roughness={0.5} />
        </RoundedBox>
        <RoundedBox args={[0.65, 0.1, 0.38]} position={[0, 0.68, -0.78]} radius={0.03}>
          <meshStandardMaterial color="#f1f5f9" roughness={0.7} />
        </RoundedBox>
        {[-0.44, 0.44].map((x) =>
          [-0.9, 0.9].map((z) => (
            <mesh key={`bed-${x}-${z}`} position={[x, 0.28, z]}>
              <cylinderGeometry args={[0.03, 0.03, 0.56]} />
              <meshStandardMaterial color="#64748b" metalness={0.7} />
            </mesh>
          ))
        )}
      </group>

      {/* Rolling Vital Signs Monitor */}
      <group position={[1.75, 0, -1.9]}>
        <mesh position={[0, 0.65, 0]}>
          <cylinderGeometry args={[0.028, 0.045, 1.3]} />
          <meshStandardMaterial color="#64748b" metalness={0.7} />
        </mesh>
        <RoundedBox args={[0.52, 0.38, 0.1]} position={[0, 1.35, 0]} radius={0.02} castShadow>
          <meshStandardMaterial color="#0f172a" roughness={0.4} />
        </RoundedBox>
        <mesh position={[0, 1.35, 0.055]}>
          <planeGeometry args={[0.45, 0.3]} />
          <meshStandardMaterial color="#020617" emissive="#10b981" emissiveIntensity={0.3} />
        </mesh>
      </group>

      {/* Medical Storage Cabinets & Sink (Back Wall) */}
      <group position={[-2.2, 0, -3.2]}>
        <RoundedBox args={[1.6, 0.9, 0.65]} position={[0, 0.45, 0]} radius={0.02} castShadow>
          <meshStandardMaterial color="#f1f5f9" roughness={0.4} />
        </RoundedBox>
        <RoundedBox args={[1.6, 0.85, 0.42]} position={[0, 2.05, -0.1]} radius={0.02} castShadow>
          <meshStandardMaterial color="#e2e8f0" roughness={0.4} />
        </RoundedBox>
        {/* Sink Basin */}
        <mesh position={[0.45, 0.91, 0]}>
          <boxGeometry args={[0.5, 0.04, 0.4]} />
          <meshStandardMaterial color="#94a3b8" metalness={0.85} roughness={0.2} />
        </mesh>
      </group>

      <OrbitControls
        target={
          cameraFocus === 'examination'
            ? [2.2, 1.0, -1.2]
            : cameraFocus === 'desk'
            ? [0.4, 0.95, 0.0]
            : [0.1, 1.15, 0.3]
        }
        enablePan={false}
        minDistance={2.1}
        maxDistance={6.2}
        minPolarAngle={0.45}
        maxPolarAngle={Math.PI / 2 - 0.06}
      />
    </group>
  );
}

export function HospitalClinicScene(props: HospitalClinicSceneProps) {
  const [webglError, setWebglError] = useState(false);

  useEffect(() => {
    try {
      const canvas = document.createElement('canvas');
      const gl = canvas.getContext('webgl') || canvas.getContext('experimental-webgl');
      if (!gl) setWebglError(true);
    } catch {
      setWebglError(true);
    }
  }, []);

  if (webglError) {
    return (
      <div className="fixed inset-0 w-screen h-screen bg-slate-950 flex items-center justify-center text-slate-300 text-sm">
        WebGL is unavailable in this browser. Enable hardware acceleration to enter the 3D clinic.
      </div>
    );
  }

  const patientPalette =
    props.patientGender === 'male'
      ? { primary: '#3b82f6', accent: '#1e3a8a' }
      : { primary: '#ec4899', accent: '#831843' };

  const patientScale =
    props.patientAge && props.patientAge < 14
      ? 0.78
      : props.patientGender === 'male'
      ? 1.04
      : 0.97;

  return (
    <div className="fixed inset-0 w-screen h-screen bg-slate-900">
      <Canvas
        shadows
        dpr={[1, 2]}
        camera={{ position: [2.1, 1.85, 3.35], fov: 44 }}
        gl={{ antialias: true, powerPreference: 'high-performance' }}
      >
        <color attach="background" args={['#dbeafe']} />
        <ambientLight intensity={0.65} />
        <hemisphereLight args={['#ffffff', '#cbd5e1', 0.6]} />
        <directionalLight
          position={[3.5, 5.5, 4.0]}
          intensity={1.15}
          castShadow
          shadow-mapSize-width={1024}
          shadow-mapSize-height={1024}
        />

        <Suspense fallback={null}>
          <Environment preset="apartment" />
          <HospitalRoom cameraFocus={props.cameraFocus || 'consultation'} />

          {/* Doctor Character (Behind Consultation Desk) */}
          <HumanoidCharacter
            glbUrl={props.doctorGlbUrl || '/models/humanoid_base.glb'}
            position={[-0.2, 0.0, -0.75]}
            rotation={[0, 0.1, 0]}
            scale={1.0}
            primaryColor={props.doctorLabCoat ? '#f8fafc' : props.doctorColor || '#0f766e'}
            accentColor={props.doctorColor || '#0f766e'}
            animState={props.doctorAnimState}
            seated
          />

          {/* Patient Character (Facing Doctor Across Desk) */}
          <HumanoidCharacter
            glbUrl={props.patientGlbUrl || '/models/humanoid_base.glb'}
            position={[0.15, 0.0, 1.0]}
            rotation={[0, Math.PI - 0.1, 0]}
            scale={patientScale}
            primaryColor={patientPalette.primary}
            accentColor={patientPalette.accent}
            animState={props.patientAnimState}
            audioLevel={props.audioLevel}
            seated
          />

          <ContactShadows position={[0, 0.01, 0]} opacity={0.35} scale={10} blur={2} />
        </Suspense>
      </Canvas>
    </div>
  );
}
