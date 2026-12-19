'use client';

import React, { useCallback, useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { useMedCoreStore } from '@/store/useMedCoreStore';
import { ClinicHud } from '@/components/hud/ClinicHud';
import { OverlaySidebar, type TextbookItem } from '@/components/hud/OverlaySidebar';
import { StationWorkstation } from '@/components/hud/StationWorkstation';

const HospitalClinicScene = dynamic(
  () => import('@/components/three/HospitalClinicScene').then((m) => m.HospitalClinicScene),
  {
    ssr: false,
    loading: () => (
      <div className="fixed inset-0 w-screen h-screen bg-slate-950 flex items-center justify-center text-teal-400 text-sm font-medium">
        Entering MedCore Hospital Suite 04...
      </div>
    ),
  }
);

export default function MedCoreSimulationPage() {
  const {
    isPatientSpeaking,
    isStudentSpeaking,
    audioLevel,
    cameraFocus,
  } = useMedCoreStore();

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [clinicData, setClinicData] = useState<any>(null);
  const [textbooks, setTextbooks] = useState<TextbookItem[]>([]);

  const refreshClinic = useCallback(async () => {
    try {
      const res = await fetch('/api/clinic');
      if (res.ok) {
        setClinicData(await res.json());
      }
    } catch {
      // ignore transient error
    }
  }, []);

  const refreshTextbooks = useCallback(async () => {
    try {
      const res = await fetch('/api/textbooks');
      if (res.ok) {
        const d = await res.json();
        setTextbooks(d.textbooks || []);
      }
    } catch {
      // ignore transient error
    }
  }, []);

  useEffect(() => {
    refreshClinic();
    refreshTextbooks();
  }, [refreshClinic, refreshTextbooks]);

  const activeSession = clinicData?.sessions?.[0] || null;
  const doctorProfile = clinicData?.user?.doctorProfile;
  const levelProgress = clinicData?.user?.levelProgress;
  const userSettings = clinicData?.user?.userSettings;

  const patientAnimState = isPatientSpeaking
    ? 'speaking'
    : activeSession?.status === 'active'
    ? 'distressed'
    : 'idle';

  const doctorAnimState = isStudentSpeaking ? 'speaking' : 'idle';

  return (
    <main className="relative w-screen h-screen overflow-hidden bg-slate-950 select-none">
      {/* 100vw x 100vh Full-Screen 3D Hospital Environment */}
      <HospitalClinicScene
        doctorColor={doctorProfile?.clothing?.startsWith('#') ? doctorProfile.clothing : '#0f766e'}
        doctorLabCoat={doctorProfile?.labCoat ?? true}
        doctorGlbUrl={doctorProfile?.customGlbUrl || undefined}
        patientGender={activeSession?.patientCase?.patient?.gender || 'female'}
        patientAge={activeSession?.patientCase?.patient?.age || 28}
        patientGlbUrl={activeSession?.patientCase?.patient?.glbModelUrl || undefined}
        patientAnimState={patientAnimState}
        doctorAnimState={doctorAnimState}
        audioLevel={audioLevel}
        cameraFocus={cameraFocus}
      />

      {/* Game HUD Overlay */}
      <ClinicHud
        doctorName={doctorProfile?.displayName || 'Dr. Ananya Rao'}
        level={levelProgress?.level || 1}
        totalXp={levelProgress?.totalXp || 0}
        activeSession={activeSession}
        subtitlesEnabled={userSettings?.subtitlesEnabled ?? true}
        onRefresh={refreshClinic}
      />

      {/* Collapsible Overlay Textbook Sidebar & In-World Workstation */}
      <OverlaySidebar
        textbooks={textbooks}
        onRefreshTextbooks={refreshTextbooks}
      >
        <StationWorkstation
          clinicData={clinicData}
          onRefresh={refreshClinic}
        />
      </OverlaySidebar>
    </main>
  );
}
