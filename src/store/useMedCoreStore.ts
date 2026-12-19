import { create } from 'zustand';

export type StationMode =
  | 'clinic'
  | 'library'
  | 'study'
  | 'mcq'
  | 'flashcards'
  | 'progress'
  | 'profile'
  | 'settings';

interface MedCoreState {
  sidebarOpen: boolean;
  activeStation: StationMode;
  patienceSeconds: number;
  isPatientSpeaking: boolean;
  isAiGenerating: boolean;
  isStudentSpeaking: boolean;
  isNetworkBusy: boolean;
  subtitles: string;
  audioLevel: number;
  cameraFocus: 'consultation' | 'examination' | 'desk';

  setSidebarOpen: (open: boolean) => void;
  setActiveStation: (station: StationMode) => void;
  setPatienceSeconds: (sec: number) => void;
  decrementPatience: () => void;
  setIsPatientSpeaking: (val: boolean) => void;
  setIsAiGenerating: (val: boolean) => void;
  setIsStudentSpeaking: (val: boolean) => void;
  setIsNetworkBusy: (val: boolean) => void;
  setSubtitles: (text: string) => void;
  setAudioLevel: (lvl: number) => void;
  setCameraFocus: (focus: 'consultation' | 'examination' | 'desk') => void;
}

export const useMedCoreStore = create<MedCoreState>((set) => ({
  sidebarOpen: false, // Default state: CLOSED
  activeStation: 'clinic',
  patienceSeconds: 15,
  isPatientSpeaking: false,
  isAiGenerating: false,
  isStudentSpeaking: false,
  isNetworkBusy: false,
  subtitles: '',
  audioLevel: 0,
  cameraFocus: 'consultation',

  setSidebarOpen: (open) => set({ sidebarOpen: open }),
  setActiveStation: (station) =>
    set({
      activeStation: station,
      sidebarOpen: station === 'clinic' ? false : true,
    }),
  setPatienceSeconds: (sec) => set({ patienceSeconds: sec }),
  decrementPatience: () =>
    set((s) => {
      // NEVER count down during speech playback, AI generation, student speaking, or network latency
      if (
        s.isPatientSpeaking ||
        s.isAiGenerating ||
        s.isStudentSpeaking ||
        s.isNetworkBusy ||
        s.activeStation !== 'clinic' ||
        s.sidebarOpen
      ) {
        return s;
      }
      return { patienceSeconds: Math.max(0, s.patienceSeconds - 1) };
    }),
  setIsPatientSpeaking: (val) => set({ isPatientSpeaking: val }),
  setIsAiGenerating: (val) => set({ isAiGenerating: val }),
  setIsStudentSpeaking: (val) => set({ isStudentSpeaking: val }),
  setIsNetworkBusy: (val) => set({ isNetworkBusy: val }),
  setSubtitles: (text) => set({ subtitles: text }),
  setAudioLevel: (lvl) => set({ audioLevel: lvl }),
  setCameraFocus: (focus) => set({ cameraFocus: focus }),
}));
