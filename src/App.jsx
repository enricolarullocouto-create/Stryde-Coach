import React, {
  useState,
  useMemo,
  useEffect,
  useCallback,
  useRef,
} from 'react';
import {
  Activity,
  Heart,
  Zap,
  ShieldAlert,
  Sliders,
  Link2,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Clock,
  MapPin,
  TrendingUp,
  ChevronRight,
  Footprints,
  Sparkles,
  BatteryCharging,
  Droplets,
  Flame,
  Gauge,
  Edit3,
  Cloud,
  Trash2,
} from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  PieChart,
  Pie,
  Cell,
  ComposedChart,
  Line,
} from 'recharts';
import { initializeApp } from 'firebase/app';
import {
  getAuth,
  signInAnonymously,
  signInWithCustomToken,
  onAuthStateChanged,
} from 'firebase/auth';
import { getFirestore, doc, getDoc, setDoc } from 'firebase/firestore';

// Configuração do Firebase/Firestore (usado quando aberto dentro do Gemini)
const firebaseConfig =
  typeof __firebase_config !== 'undefined'
    ? JSON.parse(__firebase_config)
    : null;
const appId = typeof __app_id !== 'undefined' ? __app_id : 'stryde-coach-app';
const firebaseApp = firebaseConfig ? initializeApp(firebaseConfig) : null;
const auth = firebaseApp ? getAuth(firebaseApp) : null;
const db = firebaseApp ? getFirestore(firebaseApp) : null;
const LOCAL_STORAGE_KEY = 'stryde_coach_standalone_v1';

// ============================================================================
// UTILITÁRIOS DE FORMATAÇÃO DE RITMO E TEMPO
// ============================================================================
const formatPace = (secondsPerKm) => {
  if (!secondsPerKm || isNaN(secondsPerKm) || secondsPerKm <= 0) return '--:--';
  const mins = Math.floor(secondsPerKm / 60);
  const secs = Math.round(secondsPerKm % 60);
  return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
};

// ============================================================================
// DADOS DE EXEMPLO INICIAIS (ANTES DA PRIMEIRA SINCRONIZAÇÃO REAL)
// ============================================================================
const INITIAL_WORKOUTS = [
  {
    id: 'w-1',
    isRealIcu: false,
    intervalsLoaded: true,
    date: '2026-12-03',
    title: 'Tiros VO2 Máx 6x 800m (Exemplo)',
    type: 'Intervalado',
    distanceKm: 10.2,
    durationMin: 47,
    avgPaceSec: 276,
    avgHr: 174,
    maxHr: 190,
    cadence: 184,
    elevationGain: 68,
    trainingEffectAerobic: 3.9,
    trainingEffectAnaerobic: 2.9,
    vo2Impact: '+0.4 mL/kg/min (estímulo máximo de débito cardíaco)',
    ltImpact: 'Aumenta tolerância e remoção rápida de lactato',
    splits: [315, 310, 220, 330, 218, 332, 219, 330, 217, 320],
    splitHrs: [142, 148, 185, 152, 187, 154, 188, 155, 190, 149],
    splitLabels: [
      'Aq 1.5k',
      'Aq 1k',
      'Tiro 800m',
      'Rec',
      'Tiro 800m',
      'Rec',
      'Tiro 800m',
      'Rec',
      'Tiro 800m',
      'Desaq',
    ],
  },
  {
    id: 'w-2',
    isRealIcu: false,
    intervalsLoaded: true,
    date: '2026-12-01',
    title: 'Rodagem Base Aeróbica Z2 (Exemplo)',
    type: 'Base',
    distanceKm: 8.5,
    durationMin: 44,
    avgPaceSec: 311,
    avgHr: 148,
    maxHr: 158,
    cadence: 174,
    elevationGain: 54,
    trainingEffectAerobic: 3.1,
    trainingEffectAnaerobic: 0.2,
    vo2Impact: '+0.1 mL/kg/min (expansão capilar e mitocondrial)',
    ltImpact: 'Melhora depuração basal e oxidação lipídica',
    splits: [318, 314, 310, 309, 308, 310, 311, 309],
    splitHrs: [140, 144, 147, 149, 150, 150, 151, 152],
    splitLabels: [
      'Km 1',
      'Km 2',
      'Km 3',
      'Km 4',
      'Km 5',
      'Km 6',
      'Km 7',
      'Km 8',
    ],
  },
];

const ZONE_COLORS = ['#94a3b8', '#10b981', '#f59e0b', '#f97316', '#ef4444'];

const DEFAULT_ATHLETE_PROFILE = {
  vo2Max: 60.0,
  vo2Delta: 0.6,
  lactateThresholdPaceSec: 243, // 4:03/km
  lactateThresholdHr: 178,
  restingHr: 48,
  hrvMs: 68,
  acwr: 1.05,
  readinessScore: 84,
};

const DEFAULT_GOAL =
  'Correr Meia Maratona (21K) no pace alvo de 4:00/km (~1h24m24s) e expandir a base aeróbica (18 anos)';

// ============================================================================
// COMPONENTE PRINCIPAL
// ============================================================================
export default function App() {
  const [activeTab, setActiveTab] = useState('dashboard');
  const [mobileLayoutModel, setMobileLayoutModel] = useState('today_focus');
  const [workouts, setWorkouts] = useState(INITIAL_WORKOUTS);
  const [selectedWorkout, setSelectedWorkout] = useState(INITIAL_WORKOUTS[0]);
  const [isLoadingSplits, setIsLoadingSplits] = useState(false);
  const [garminConnected, setGarminConnected] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [lastSyncText, setLastSyncText] = useState(
    'Aguardando sincronização...'
  );
  const [toastMessage, setToastMessage] = useState(null);

  // Autenticação e Persistência Híbrida (Gemini Firestore + LocalStorage Standalone)
  const [userId, setUserId] = useState(null);
  const [cloudStatus, setCloudStatus] = useState('loading');
  const hasLoadedInitialRef = useRef(false);

  // Perfil Fisiológico Calibrado do Garmin
  const [athleteProfile, setAthleteProfile] = useState(DEFAULT_ATHLETE_PROFILE);
  const [isEditingPhysiology, setIsEditingPhysiology] = useState(false);
  const [physioDraft, setPhysioDraft] = useState({
    vo2Max: '60.0',
    ltPaceMin: '4',
    ltPaceSec: '03',
    ltHr: '178',
  });

  // Minha Metodologia Personalizada
  const [customGoal, setCustomGoal] = useState(DEFAULT_GOAL);
  const [isEditingGoal, setIsEditingGoal] = useState(false);
  const [goalDraft, setGoalDraft] = useState(DEFAULT_GOAL);
  const [targetHmPaceSec, setTargetHmPaceSec] = useState(240); // 4:00/km (Meta 21K)
  const [customCycle, setCustomCycle] = useState('polarizado');
  const [blockWeek, setBlockWeek] = useState(1);

  // Feedback Subjetivo Pós-Treino (PSE) salvo por ID do treino
  const [workoutFeedbacks, setWorkoutFeedbacks] = useState({});

  // Limpeza de eventos enviados anteriormente ao Intervals.icu / Garmin
  const [isCleaningEvents, setIsCleaningEvents] = useState(false);

  // Credenciais Intervals.icu (Ponte Oficial Garmin)
  const [garminConfig, setGarminConfig] = useState({
    athleteId: '',
    apiKey: '',
    autoSyncOnOpen: true,
    syncHRV: true,
  });

  // Calculadora de Nutrição & Hidratação
  const [nutritionInputs, setNutritionInputs] = useState({
    durationMin: 60,
    tempCelsius: 25,
    sweatRate: 'medio',
    workoutIntensity: 'base',
  });

  const showToast = useCallback((text, type = 'success') => {
    setToastMessage({ text, type });
    setTimeout(() => setToastMessage(null), 4500);
  }, []);

  // Configura meta tags PWA para tela cheia no celular (Vercel / GitHub Pages)
  useEffect(() => {
    document.title = 'Stryde Coach';
    const ensureMeta = (name, content) => {
      let tag = document.querySelector(`meta[name="${name}"]`);
      if (!tag) {
        tag = document.createElement('meta');
        tag.setAttribute('name', name);
        document.head.appendChild(tag);
      }
      tag.setAttribute('content', content);
    };
    ensureMeta('theme-color', '#020617');
    ensureMeta('apple-mobile-web-app-capable', 'yes');
    ensureMeta('apple-mobile-web-app-status-bar-style', 'black-translucent');
    ensureMeta('apple-mobile-web-app-title', 'Stryde Coach');
  }, []);

  // 1. Autenticação Firebase (quando no Gemini) ou Modo Standalone (Vercel)
  useEffect(() => {
    if (!auth) {
      setCloudStatus('local');
      return;
    }

    const initAuth = async () => {
      try {
        if (
          typeof __initial_auth_token !== 'undefined' &&
          __initial_auth_token
        ) {
          await signInWithCustomToken(auth, __initial_auth_token);
        } else {
          await signInAnonymously(auth);
        }
      } catch (err) {
        console.error('Erro na autenticação Gemini:', err);
        setCloudStatus('local');
      }
    };

    initAuth();
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      if (user) {
        setUserId(user.uid);
      }
    });
    return () => unsubscribe();
  }, []);

  // Helper para salvar configurações no dispositivo (localStorage) e no Gemini (Firestore)
  const persistToCloud = useCallback(
    async (overrides = {}) => {
      const payload = {
        garminConfig: overrides.garminConfig ?? garminConfig,
        athleteProfile: overrides.athleteProfile ?? athleteProfile,
        customGoal: overrides.customGoal ?? customGoal,
        targetHmPaceSec: overrides.targetHmPaceSec ?? targetHmPaceSec,
        customCycle: overrides.customCycle ?? customCycle,
        blockWeek: overrides.blockWeek ?? blockWeek,
        workoutFeedbacks: overrides.workoutFeedbacks ?? workoutFeedbacks,
        mobileLayoutModel: overrides.mobileLayoutModel ?? mobileLayoutModel,
        updatedAt: new Date().toISOString(),
      };

      // 1. Salva localmente no celular (essencial para Vercel / PWA standalone)
      try {
        window.localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(payload));
      } catch (e) {
        console.warn('LocalStorage indisponível:', e);
      }

      // 2. Salva na nuvem do Gemini se autenticado
      if (!db || !userId) {
        setCloudStatus('local');
        return;
      }
      setCloudStatus('saving');
      try {
        const docRef = doc(
          db,
          'artifacts',
          appId,
          'users',
          userId,
          'stryde_data',
          'settings'
        );
        await setDoc(docRef, payload, { merge: true });
        setCloudStatus('saved');
      } catch (err) {
        console.error('Erro ao salvar no Gemini:', err);
        setCloudStatus('local');
      }
    },
    [
      userId,
      garminConfig,
      athleteProfile,
      customGoal,
      targetHmPaceSec,
      customCycle,
      blockWeek,
      workoutFeedbacks,
      mobileLayoutModel,
    ]
  );

  // 2. Sincronização Real via API do Intervals.icu (Ponte Garmin)
  const syncFromIntervals = useCallback(
    async (configToUse = garminConfig, isSilent = false) => {
      const cleanId = (configToUse.athleteId || '').trim();
      const cleanKey = (configToUse.apiKey || '').trim();

      if (!cleanId || !cleanKey) {
        if (!isSilent) {
          showToast(
            'Preencha seu Athlete ID e API Key na aba Conexão Garmin.',
            'error'
          );
        }
        return;
      }

      setIsSyncing(true);
      setLastSyncText('Sincronizando com Garmin...');

      try {
        const authHeader = 'Basic ' + btoa(`API_KEY:${cleanKey}`);
        const oldestDate = new Date();
        oldestDate.setDate(oldestDate.getDate() - 45);
        const oldestStr = oldestDate.toISOString().slice(0, 10);

        const actRes = await fetch(
          `https://intervals.icu/api/v1/athlete/${encodeURIComponent(
            cleanId
          )}/activities?oldest=${oldestStr}`,
          {
            headers: {
              Authorization: authHeader,
              Accept: 'application/json',
            },
          }
        );

        if (!actRes.ok) {
          throw new Error(`HTTP ${actRes.status}`);
        }

        const activities = await actRes.json();
        const runs = (Array.isArray(activities) ? activities : [])
          .filter((a) => (a.type || '').toLowerCase().includes('run'))
          .sort((a, b) =>
            (b.start_date_local || '').localeCompare(a.start_date_local || '')
          );

        const mappedWorkouts = runs.map((act, idx) => {
          const distKm = Number(((act.distance || 0) / 1000).toFixed(2));
          const durSec = act.moving_time || act.elapsed_time || 0;
          const durMin = Math.max(1, Math.round(durSec / 60));
          const paceSec = distKm > 0 ? Math.round(durSec / distKm) : 300;
          const avgHr = Math.round(act.average_heartrate || 152);
          const maxHr = Math.round(act.max_heartrate || avgHr + 18);

          let workoutType = 'Base';
          if (
            (act.name || '').toLowerCase().includes('tiro') ||
            (act.name || '').toLowerCase().includes('vo2') ||
            (act.name || '').toLowerCase().includes('interval') ||
            avgHr >= (athleteProfile.lactateThresholdHr || 178) + 2
          ) {
            workoutType = 'Intervalado';
          } else if (
            (act.name || '').toLowerCase().includes('limiar') ||
            (act.name || '').toLowerCase().includes('tempo') ||
            avgHr >= (athleteProfile.lactateThresholdHr || 178) - 6
          ) {
            workoutType = 'Limiar';
          } else if (distKm >= 13) {
            workoutType = 'Longão';
          }

          const numSplits = Math.max(4, Math.min(12, Math.round(distKm) || 6));
          const splits = Array.from({ length: numSplits }, (_, i) => {
            const drift = Math.round((i - numSplits / 2) * 1.5);
            return Math.max(190, paceSec + drift);
          });
          const splitHrs = Array.from({ length: numSplits }, (_, i) => {
            const drift = Math.round((i - numSplits / 2) * 2.0);
            return Math.min(205, Math.max(110, avgHr + drift));
          });

          return {
            id: act.id || `icu-${idx}`,
            isRealIcu: true,
            intervalsLoaded: false,
            date: (act.start_date_local || '').slice(0, 10),
            title: act.name || `Corrida Garmin (${distKm} km)`,
            type: workoutType,
            distanceKm: distKm,
            durationMin: durMin,
            avgPaceSec: paceSec,
            avgHr,
            maxHr,
            cadence: Math.round(
              (act.average_cadence || 88) * (act.average_cadence < 120 ? 2 : 1)
            ),
            elevationGain: Math.round(act.total_elevation_gain || 0),
            trainingEffectAerobic: Number(
              Math.min(
                5.0,
                (act.icu_training_load || durMin * 0.9) / 32
              ).toFixed(1)
            ),
            trainingEffectAnaerobic: Number(
              workoutType === 'Intervalado'
                ? 2.8
                : workoutType === 'Limiar'
                ? 1.8
                : 0.4
            ),
            vo2Impact:
              workoutType === 'Intervalado'
                ? '+0.4 mL/kg/min (estímulo máximo de débito cardíaco)'
                : workoutType === 'Longão'
                ? '+0.3 mL/kg/min (eficiência aeróbica prolongada)'
                : '+0.1 mL/kg/min (expansão capilar e mitocondrial)',
            ltImpact:
              workoutType === 'Limiar'
                ? 'Estímulo direto no Limiar de Lactato (eleva velocidade sustentável)'
                : workoutType === 'Intervalado'
                ? 'Aumenta tolerância e remoção rápida de lactato'
                : 'Melhora depuração basal e oxidação lipídica',
            splits,
            splitHrs,
            splitLabels: splits.map((_, i) => `Km ${i + 1}`),
          };
        });

        // Busca dados de bem-estar (HRV e FC de repouso)
        if (configToUse.syncHRV) {
          try {
            const wellRes = await fetch(
              `https://intervals.icu/api/v1/athlete/${encodeURIComponent(
                cleanId
              )}/wellness?oldest=${oldestStr}`,
              {
                headers: {
                  Authorization: authHeader,
                  Accept: 'application/json',
                },
              }
            );
            if (wellRes.ok) {
              const wellList = await wellRes.json();
              const latestWell = Array.isArray(wellList)
                ? [...wellList].reverse().find((w) => w.hrv || w.restingHR)
                : null;
              if (latestWell) {
                setAthleteProfile((prev) => ({
                  ...prev,
                  hrvMs: latestWell.hrv
                    ? Math.round(latestWell.hrv)
                    : prev.hrvMs,
                  restingHr: latestWell.restingHR
                    ? Math.round(latestWell.restingHR)
                    : prev.restingHr,
                }));
              }
            }
          } catch (wellErr) {
            console.warn('Wellness opcional indisponível:', wellErr);
          }
        }

        setWorkouts(mappedWorkouts);
        setSelectedWorkout(mappedWorkouts[0] || null);
        setGarminConnected(true);
        setLastSyncText(
          `Sincronizado (${new Date().toLocaleTimeString('pt-BR', {
            hour: '2-digit',
            minute: '2-digit',
          })})`
        );
        if (!isSilent) {
          showToast(
            `${mappedWorkouts.length} corrida(s) reais sincronizadas do Garmin!`
          );
        }
      } catch (err) {
        console.error('Erro na sincronização Intervals.icu:', err);
        if (!isSilent) {
          showToast(
            'Falha ao conectar com o Intervals.icu. Verifique seu ID e API Key.',
            'error'
          );
        }
      } finally {
        setIsSyncing(false);
      }
    },
    [garminConfig, athleteProfile.lactateThresholdHr, showToast]
  );

  // Busca as voltas/intervalos reais (picos de tiros, pausas e laps do Garmin) ao selecionar um treino
  useEffect(() => {
    const cleanKey = (garminConfig.apiKey || '').trim();
    if (
      !selectedWorkout ||
      !selectedWorkout.isRealIcu ||
      selectedWorkout.intervalsLoaded ||
      !cleanKey
    ) {
      return;
    }

    let cancelled = false;
    const fetchWorkoutIntervals = async () => {
      setIsLoadingSplits(true);
      try {
        const authHeader = 'Basic ' + btoa(`API_KEY:${cleanKey}`);
        const res = await fetch(
          `https://intervals.icu/api/v1/activity/${encodeURIComponent(
            selectedWorkout.id
          )}/intervals`,
          {
            headers: {
              Authorization: authHeader,
              Accept: 'application/json',
            },
          }
        );

        if (!res.ok) return;
        const data = await res.json();
        const rawList = Array.isArray(data) ? data : data?.icu_intervals || [];
        const validIntervals = rawList.filter(
          (iv) =>
            (iv.distance || 0) >= 80 &&
            (iv.moving_time || iv.elapsed_time || 0) >= 15
        );

        if (validIntervals.length >= 2 && !cancelled) {
          const realSplits = validIntervals.map((iv) => {
            const dist = iv.distance || 0;
            const time = iv.moving_time || iv.elapsed_time || 0;
            const speed =
              iv.average_speed && iv.average_speed > 0
                ? iv.average_speed
                : dist / time;
            return speed > 0
              ? Math.round(1000 / speed)
              : selectedWorkout.avgPaceSec;
          });

          const realHrs = validIntervals.map((iv) =>
            Math.round(iv.average_heartrate || selectedWorkout.avgHr)
          );

          const realLabels = validIntervals.map((iv, idx) => {
            if (iv.label) return iv.label;
            const d = iv.distance || 0;
            const distTag =
              d >= 1000 ? `${(d / 1000).toFixed(1)}k` : `${Math.round(d)}m`;
            const isWork = iv.type === 'WORK';
            return isWork ? `Tiro ${distTag}` : `V${idx + 1} (${distTag})`;
          });

          const hasWorkIntervals = validIntervals.some(
            (iv) => iv.type === 'WORK'
          );
          const fastestLapPace = Math.min(...realSplits);

          const updatedWorkout = {
            ...selectedWorkout,
            intervalsLoaded: true,
            type:
              hasWorkIntervals &&
              fastestLapPace <=
                (athleteProfile.lactateThresholdPaceSec || 243) - 10
                ? 'Intervalado'
                : selectedWorkout.type,
            splits: realSplits,
            splitHrs: realHrs,
            splitLabels: realLabels,
          };

          setSelectedWorkout(updatedWorkout);
          setWorkouts((prev) =>
            prev.map((w) => (w.id === updatedWorkout.id ? updatedWorkout : w))
          );
        } else if (!cancelled) {
          setSelectedWorkout((prev) =>
            prev ? { ...prev, intervalsLoaded: true } : prev
          );
        }
      } catch (err) {
        console.error('Erro ao buscar voltas reais do treino:', err);
      } finally {
        if (!cancelled) setIsLoadingSplits(false);
      }
    };

    fetchWorkoutIntervals();
    return () => {
      cancelled = true;
    };
  }, [
    selectedWorkout,
    garminConfig.apiKey,
    athleteProfile.lactateThresholdPaceSec,
  ]);

  // 3. Carrega dados salvos (do LocalStorage no Vercel/PWA ou da nuvem no Gemini)
  useEffect(() => {
    if (hasLoadedInitialRef.current) return;
    // Se existe Firebase no ambiente, aguarda o userId; caso contrário carrega direto do celular
    if (db && !userId) return;
    hasLoadedInitialRef.current = true;

    const applySavedData = (saved) => {
      if (!saved) return;
      if (saved.garminConfig) setGarminConfig(saved.garminConfig);
      if (saved.athleteProfile) {
        setAthleteProfile(saved.athleteProfile);
        setPhysioDraft({
          vo2Max: String(saved.athleteProfile.vo2Max ?? 60.0),
          ltPaceMin: String(
            Math.floor(
              (saved.athleteProfile.lactateThresholdPaceSec ?? 243) / 60
            )
          ),
          ltPaceSec: String(
            (saved.athleteProfile.lactateThresholdPaceSec ?? 243) % 60
          ).padStart(2, '0'),
          ltHr: String(saved.athleteProfile.lactateThresholdHr ?? 178),
        });
      }
      if (saved.customGoal) setCustomGoal(saved.customGoal);
      if (saved.targetHmPaceSec) setTargetHmPaceSec(saved.targetHmPaceSec);
      if (saved.customCycle) setCustomCycle(saved.customCycle);
      if (saved.blockWeek) setBlockWeek(saved.blockWeek);
      if (saved.workoutFeedbacks) setWorkoutFeedbacks(saved.workoutFeedbacks);
      if (saved.mobileLayoutModel)
        setMobileLayoutModel(saved.mobileLayoutModel);

      if (
        saved.garminConfig?.athleteId &&
        saved.garminConfig?.apiKey &&
        saved.garminConfig?.autoSyncOnOpen !== false
      ) {
        syncFromIntervals(saved.garminConfig, true);
      }
    };

    const loadInitialSettings = async () => {
      let localData = null;
      try {
        const rawLocal = window.localStorage.getItem(LOCAL_STORAGE_KEY);
        if (rawLocal) localData = JSON.parse(rawLocal);
      } catch (e) {
        console.warn('Falha ao ler localStorage:', e);
      }

      if (!db || !userId) {
        if (localData) applySavedData(localData);
        setCloudStatus('local');
        return;
      }

      try {
        const docRef = doc(
          db,
          'artifacts',
          appId,
          'users',
          userId,
          'stryde_data',
          'settings'
        );
        const snap = await getDoc(docRef);
        if (snap.exists()) {
          applySavedData(snap.data());
        } else if (localData) {
          applySavedData(localData);
        }
        setCloudStatus('saved');
      } catch (err) {
        console.error('Erro ao carregar dados do Gemini:', err);
        if (localData) applySavedData(localData);
        setCloudStatus('local');
      }
    };

    loadInitialSettings();
  }, [db, userId, syncFromIntervals]);

  // Salvar calibração manual de VO2 Máx e Limiar de Lactato
  const handleSavePhysiology = (e) => {
    e.preventDefault();
    const parsedVo2 = parseFloat(physioDraft.vo2Max);
    const parsedMin = parseInt(physioDraft.ltPaceMin, 10);
    const parsedSec = parseInt(physioDraft.ltPaceSec, 10);
    const parsedHr = parseInt(physioDraft.ltHr, 10);

    const newVo2 =
      !isNaN(parsedVo2) && parsedVo2 > 20 && parsedVo2 < 95
        ? parsedVo2
        : athleteProfile.vo2Max;
    const newLtPace =
      !isNaN(parsedMin) && !isNaN(parsedSec)
        ? parsedMin * 60 + parsedSec
        : athleteProfile.lactateThresholdPaceSec;
    const newLtHr =
      !isNaN(parsedHr) && parsedHr > 100 && parsedHr < 225
        ? parsedHr
        : athleteProfile.lactateThresholdHr;

    const updatedProfile = {
      ...athleteProfile,
      vo2Max: Number(newVo2.toFixed(1)),
      lactateThresholdPaceSec: newLtPace,
      lactateThresholdHr: newLtHr,
    };

    setAthleteProfile(updatedProfile);
    setIsEditingPhysiology(false);
    persistToCloud({
      garminConfig,
      athleteProfile: updatedProfile,
      customGoal,
      targetHmPaceSec,
      customCycle,
      blockWeek,
      workoutFeedbacks,
    });
    showToast('VO2 Máx e Limiar de Lactato salvos!');
  };

  // Salvar feedback subjetivo (PSE) de um treino
  const handleSetWorkoutFeedback = (workoutId, feedbackLevel) => {
    const updatedFeedbacks = {
      ...workoutFeedbacks,
      [workoutId]: feedbackLevel,
    };
    setWorkoutFeedbacks(updatedFeedbacks);
    persistToCloud({
      garminConfig,
      athleteProfile,
      customGoal,
      targetHmPaceSec,
      customCycle,
      blockWeek,
      workoutFeedbacks: updatedFeedbacks,
    });
    const labels = {
      facil: 'Fácil / Sobrando energia',
      moderado: 'Moderado / Controlado',
      pesado: 'Pesado / Pernas cansadas (ajuste de carga ativado)',
    };
    showToast(`Feedback salvo: ${labels[feedbackLevel]}`);
  };

  // Salvar credenciais do Intervals.icu e disparar sincronização
  const handleSaveGarminKeys = (e) => {
    e.preventDefault();
    persistToCloud({
      garminConfig,
      athleteProfile,
      customGoal,
      targetHmPaceSec,
      customCycle,
      blockWeek,
      workoutFeedbacks,
    });
    syncFromIntervals(garminConfig, false);
  };

  // ============================================================================
  // CÁLCULOS ANALÍTICOS REAIS A PARTIR DOS TREINOS SINCRONIZADOS
  // ============================================================================
  const stats = useMemo(() => {
    const totalKm = workouts.reduce((acc, w) => acc + w.distanceKm, 0);
    const totalMin = workouts.reduce((acc, w) => acc + w.durationMin, 0);
    const weightedPace =
      totalKm > 0
        ? workouts.reduce((acc, w) => acc + w.avgPaceSec * w.distanceKm, 0) /
          totalKm
        : 0;

    // Progressão de Volume Semanal (Segunda a Domingo das últimas 6 semanas até hoje)
    const today = new Date();
    const dayOfWeek = today.getDay();
    const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
    const currentMonday = new Date(today);
    currentMonday.setHours(0, 0, 0, 0);
    currentMonday.setDate(today.getDate() + diffToMonday);

    const weeklyProgress = Array.from({ length: 6 }, (_, idx) => {
      const weeksAgo = 5 - idx;
      const weekStart = new Date(currentMonday);
      weekStart.setDate(currentMonday.getDate() - weeksAgo * 7);
      const weekEnd = new Date(weekStart);
      weekEnd.setDate(weekStart.getDate() + 6);

      const startStr = weekStart.toISOString().slice(0, 10);
      const endStr = weekEnd.toISOString().slice(0, 10);

      const kmInWeek = workouts
        .filter((w) => w.date >= startStr && w.date <= endStr)
        .reduce((acc, w) => acc + w.distanceKm, 0);

      const label =
        weeksAgo === 0
          ? 'Atual'
          : `${String(weekStart.getDate()).padStart(2, '0')}/${String(
              weekStart.getMonth() + 1
            ).padStart(2, '0')}`;

      const targetKm = blockWeek === 4 && weeksAgo === 0 ? 32 : 42;

      return {
        week: label,
        km: Number(kmInWeek.toFixed(1)),
        target: targetKm,
      };
    });

    // ACWR real (Carga dos últimos 7 dias vs média semanal dos últimos 28 dias)
    const last7Cutoff = new Date(today);
    last7Cutoff.setDate(today.getDate() - 7);
    const last28Cutoff = new Date(today);
    last28Cutoff.setDate(today.getDate() - 28);

    const str7 = last7Cutoff.toISOString().slice(0, 10);
    const str28 = last28Cutoff.toISOString().slice(0, 10);

    const acuteLoad = workouts
      .filter((w) => w.date >= str7)
      .reduce((acc, w) => acc + w.distanceKm * (w.avgHr / 145), 0);

    const chronicLoadTotal = workouts
      .filter((w) => w.date >= str28)
      .reduce((acc, w) => acc + w.distanceKm * (w.avgHr / 145), 0);

    const chronicWeeklyAvg = chronicLoadTotal / 4;
    const calculatedAcwr =
      chronicWeeklyAvg > 0
        ? Number((acuteLoad / chronicWeeklyAvg).toFixed(2))
        : athleteProfile.acwr;

    // Distribuição real por zonas de FC baseadas na FC de Limiar calibrada
    const ltHr = athleteProfile.lactateThresholdHr || 178;
    const zoneMinutes = [0, 0, 0, 0, 0];
    workouts.forEach((w) => {
      const ratio = (w.avgHr || 145) / ltHr;
      if (ratio < 0.76) zoneMinutes[0] += w.durationMin;
      else if (ratio < 0.86) zoneMinutes[1] += w.durationMin;
      else if (ratio < 0.94) zoneMinutes[2] += w.durationMin;
      else if (ratio <= 1.01) zoneMinutes[3] += w.durationMin;
      else zoneMinutes[4] += w.durationMin;
    });

    const totalZoneMin = zoneMinutes.reduce((a, b) => a + b, 0) || 1;
    const zoneDistribution = [
      {
        name: 'Z1 (Recup.)',
        value: Math.round((zoneMinutes[0] / totalZoneMin) * 100),
      },
      {
        name: 'Z2 (Base)',
        value: Math.round((zoneMinutes[1] / totalZoneMin) * 100),
      },
      {
        name: 'Z3 (Tempo)',
        value: Math.round((zoneMinutes[2] / totalZoneMin) * 100),
      },
      {
        name: 'Z4 (Limiar)',
        value: Math.round((zoneMinutes[3] / totalZoneMin) * 100),
      },
      {
        name: 'Z5 (VO2 Máx)',
        value: Math.round((zoneMinutes[4] / totalZoneMin) * 100),
      },
    ];

    return {
      totalKm: totalKm.toFixed(1),
      totalMin,
      avgPace: formatPace(weightedPace),
      count: workouts.length,
      weeklyProgress,
      zoneDistribution,
      acwr: calculatedAcwr,
      currentWeekKm: weeklyProgress[weeklyProgress.length - 1]?.km || 0,
    };
  }, [
    workouts,
    athleteProfile.lactateThresholdHr,
    athleteProfile.acwr,
    blockWeek,
  ]);

  // Curva de Eficiência Cardíaca (Pace vs FC)
  const efficiencyChartData = useMemo(() => {
    return [...workouts]
      .reverse()
      .slice(-12)
      .map((w) => ({
        date: w.date.slice(5),
        title: w.title,
        paceMinPerKm: Number((w.avgPaceSec / 60).toFixed(2)),
        paceLabel: formatPace(w.avgPaceSec),
        avgHr: w.avgHr,
      }));
  }, [workouts]);

  // Motor de Recomendação Dinâmico (Exclusivo da sua Metodologia Personalizada)
  const recommendations = useMemo(() => {
    const baseLtPace = athleteProfile.lactateThresholdPaceSec;
    const ltHr = athleteProfile.lactateThresholdHr;
    const latestWorkout = workouts[0];
    const latestFeedback = latestWorkout
      ? workoutFeedbacks[latestWorkout.id]
      : null;
    const isHeavyLegs = latestFeedback === 'pesado';
    const isHighFatigue = stats.acwr > 1.3 || isHeavyLegs;
    const isRecoveryWeek = blockWeek === 4;

    // 1. Analisa as corridas reais sincronizadas recentemente (últimos 14 dias)
    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - 14);
    const cutoffStr = cutoffDate.toISOString().slice(0, 10);

    const recentRuns = garminConnected
      ? workouts.filter(
          (w) => w.date >= cutoffStr && w.distanceKm >= 2 && w.avgPaceSec > 150
        )
      : [];

    let observedLtPace = null;
    if (recentRuns.length > 0) {
      const estimatedThresholds = recentRuns.map((w) => {
        const hrRatio = Math.min(
          1.08,
          Math.max(0.75, (w.avgHr || ltHr * 0.85) / ltHr)
        );
        return Math.round(w.avgPaceSec * Math.pow(hrRatio, 1.35));
      });
      estimatedThresholds.sort((a, b) => a - b);
      const topSlice = estimatedThresholds.slice(
        0,
        Math.max(1, Math.ceil(estimatedThresholds.length / 2))
      );
      observedLtPace = Math.round(
        topSlice.reduce((acc, val) => acc + val, 0) / topSlice.length
      );
    }

    // 2. Combina 60% dos seus dados calibrados (VO2/Limiar) + 40% do desempenho real nas corridas da semana
    const effectiveLtPace =
      observedLtPace !== null
        ? Math.round(baseLtPace * 0.6 + observedLtPace * 0.4)
        : baseLtPace;

    const fastestRecentPace =
      recentRuns.length > 0
        ? Math.min(...recentRuns.map((w) => w.avgPaceSec))
        : null;
    const speedReserveBonus =
      fastestRecentPace && fastestRecentPace < effectiveLtPace
        ? Math.min(8, Math.round((effectiveLtPace - fastestRecentPace) * 0.35))
        : 0;
    const vo2Bonus =
      Math.max(0, Math.round((athleteProfile.vo2Max - 54) * 1.2)) +
      speedReserveBonus;

    const ltPace = effectiveLtPace;
    const specificHmPace = Math.round(
      (ltPace + 8) * 0.55 + targetHmPaceSec * 0.45
    );
    const paceSourceTag = isHeavyLegs
      ? 'Ajustado: Último treino marcado como Pesado (PSE)'
      : observedLtPace !== null
      ? `Calibrado: Garmin + ${
          recentRuns.length
        } corrida(s) recentes (${formatPace(ltPace)}/km)`
      : `Calibrado: Limiar Garmin (${formatPace(ltPace)}/km)`;

    const volumeFactor = isHighFatigue
      ? 0.7
      : isRecoveryWeek
      ? 0.75
      : 1 + (blockWeek - 1) * 0.08;

    const tuesdaySession =
      customCycle === 'polarizado'
        ? {
            day: 'Terça-feira (Manhã/Tarde + Calistenia)',
            title: isHighFatigue
              ? isHeavyLegs
                ? 'Rodagem Leve Z2 (Pernas Pesadas no Último Treino)'
                : 'Rodagem Leve Z2 (Trava ACWR > 1.3)'
              : `Tiros VO2 Máx (${Math.max(
                  4,
                  Math.round(6 * volumeFactor)
                )}x 800m)`,
            tag: `Qualidade • ${paceSourceTag}`,
            paceTarget: isHighFatigue
              ? `${formatPace(ltPace + 52)} – ${formatPace(ltPace + 68)}/km`
              : `${formatPace(ltPace - 25 - vo2Bonus)} – ${formatPace(
                  ltPace - 17 - vo2Bonus
                )}/km`,
            hrTarget: isHighFatigue
              ? `${Math.round(ltHr * 0.78)}–${Math.round(ltHr * 0.85)} bpm`
              : `${Math.round(ltHr * 1.03)}–${Math.round(ltHr * 1.08)} bpm`,
            duration: `${Math.round(52 * volumeFactor)} min`,
            description: isHighFatigue
              ? 'Substituição automática por rodagem leve para recuperação muscular e articular.'
              : 'Aquecimento 12 min Z1–Z2 + tiros fortes de 800m com 2 min trote leve + 8 min desaquecimento. Ideal antes ou longe da calistenia.',
            vo2Gain:
              'Estímulo máximo de débito cardíaco e extração periférica de O2.',
            ltGain:
              'Eleva o teto aeróbico para puxar o limiar para cima nas semanas seguintes.',
          }
        : customCycle === 'limiar'
        ? {
            day: 'Terça-feira (Manhã/Tarde + Calistenia)',
            title: isHighFatigue
              ? 'Rodagem Leve Z2 (Recuperação)'
              : `Limiar Controlado (${Math.max(
                  3,
                  Math.round(4 * volumeFactor)
                )}x 2.000m)`,
            tag: `Limiar • ${paceSourceTag}`,
            paceTarget: `${formatPace(ltPace - 4)} – ${formatPace(
              ltPace + 4
            )}/km`,
            hrTarget: `${Math.round(ltHr * 0.97)}–${Math.round(
              ltHr * 1.01
            )} bpm`,
            duration: `${Math.round(55 * volumeFactor)} min`,
            description:
              'Blocos longos no ritmo exato do seu Limiar de Lactato com 90s de recuperação ativa. Máximo ganho metabólico sem fadiga neuromuscular excessiva.',
            vo2Gain:
              'Sustenta alto volume de consumo de oxigênio sem acúmulo extremo de lactato.',
            ltGain:
              'Aumenta a densidade de transportadores MCT1/MCT4 para depurar lactato mais rápido.',
          }
        : {
            day: 'Terça-feira (Manhã/Tarde + Calistenia)',
            title: isHighFatigue
              ? 'Rodagem Leve Z2 (Recuperação)'
              : `Progressivo Ritmo 21K (${Math.round(10 * volumeFactor)} km)`,
            tag: `Específico 21K • ${paceSourceTag}`,
            paceTarget: `${formatPace(specificHmPace - 4)} – ${formatPace(
              specificHmPace + 4
            )}/km`,
            hrTarget: `${Math.round(ltHr * 0.93)}–${Math.round(
              ltHr * 0.98
            )} bpm`,
            duration: `${Math.round(50 * volumeFactor)} min`,
            description:
              '3 km aquecimento Z2 + bloco contínuo no pace alvo de Meia Maratona + 1.5 km solto.',
            vo2Gain:
              'Melhora a economia de corrida (menor gasto de O2 no ritmo de prova).',
            ltGain:
              'Estabiliza a produção de lactato em esforços contínuos de 80–90 minutos.',
          };

    const wednesdaySession = {
      day: 'Quarta-feira (Descanso da Academia)',
      title: `Rodagem Base Aeróbica Z2 (${Math.round(8 * volumeFactor)} km)`,
      tag: 'Base Aeróbica • Construção Capilar',
      paceTarget: `${formatPace(ltPace + 52)} – ${formatPace(ltPace + 68)}/km`,
      hrTarget: `${Math.round(ltHr * 0.77)}–${Math.round(ltHr * 0.85)} bpm`,
      duration: `${Math.round(45 * volumeFactor)} min`,
      description:
        'Corrida contínua 100% confortável (consegue conversar frases inteiras). Aproveita o dia sem academia para construir base aeróbica sem desgaste.',
      vo2Gain:
        'Aumenta capilarização muscular e volume sistólico em repouso/submáximo.',
      ltGain:
        'Melhora a oxidação de gorduras e poupa glicogênio para os treinos fortes.',
    };

    const thursdaySession =
      customCycle === 'polarizado'
        ? {
            day: 'Quinta-feira (Peito na Academia)',
            title: isHighFatigue
              ? 'Rodagem Regenerativa Z1–Z2'
              : `Tiros Curtos Velocidade (${Math.max(
                  6,
                  Math.round(10 * volumeFactor)
                )}x 400m)`,
            tag: `Qualidade #2 • ${paceSourceTag}`,
            paceTarget: `${formatPace(ltPace - 33 - vo2Bonus)} – ${formatPace(
              ltPace - 25 - vo2Bonus
            )}/km`,
            hrTarget: `${Math.round(ltHr * 1.02)}–${Math.round(
              ltHr * 1.07
            )} bpm`,
            duration: `${Math.round(48 * volumeFactor)} min`,
            description:
              'Como o treino de academia é Peito (membros superiores), suas pernas ficam livres para estímulos rápidos de 400m com 90s pausa antes do treino de perna na sexta.',
            vo2Gain:
              'Recruta fibras rápidas tipo IIa e eleva a potência aeróbica.',
            ltGain:
              'Melhora a mecânica de passada e eficiência neuromuscular em ritmos altos.',
          }
        : {
            day: 'Quinta-feira (Peito na Academia)',
            title: isHighFatigue
              ? 'Rodagem Regenerativa Z1–Z2'
              : `Tempo Run / Limiar Contínuo (${Math.round(
                  24 * volumeFactor
                )} min)`,
            tag: `Qualidade #2 • ${paceSourceTag}`,
            paceTarget: `${formatPace(ltPace - 2)} – ${formatPace(
              ltPace + 6
            )}/km`,
            hrTarget: `${Math.round(ltHr * 0.96)}–${Math.round(
              ltHr * 1.0
            )} bpm`,
            duration: `${Math.round(46 * volumeFactor)} min`,
            description:
              'Aquecimento 12 min + bloco contínuo controlado no limiar + 10 min solto. Garante pernas recuperadas para o treino de perna da sexta-feira.',
            vo2Gain: 'Eleva a fração sustentável do VO2 Máx.',
            ltGain:
              'Desloca a curva de lactato para a direita (mais velocidade na mesma FC).',
          };

    const sundaySession = {
      day: 'Domingo (Longão Semanal • Descanso Academia)',
      title: `Longão Progressivo para 21K (${Math.round(
        15 * volumeFactor
      )} km)`,
      tag:
        customCycle === 'especifico_hm'
          ? 'Longão + Bloco 21K'
          : 'Longão Base Aeróbica',
      paceTarget:
        customCycle === 'especifico_hm'
          ? `${formatPace(ltPace + 45)} → ${formatPace(specificHmPace)}/km`
          : `${formatPace(ltPace + 48)} – ${formatPace(ltPace + 64)}/km`,
      hrTarget: `${Math.round(ltHr * 0.8)}–${Math.round(ltHr * 0.91)} bpm`,
      duration: `${Math.round(80 * volumeFactor)} min`,
      description:
        customCycle === 'especifico_hm'
          ? 'Primeiros 10 km em Z2 confortável e últimos 4–5 km encaixando no ritmo alvo de Meia Maratona.'
          : 'Ritmo constante e controlado em Z2 do início ao fim para expandir resistência aeróbica e tolerância articular para os 21 km.',
      vo2Gain: 'Maximiza biogênese mitocondrial nas fibras de contração lenta.',
      ltGain:
        'Aumenta resistência à fadiga periférica após 60+ minutos de corrida.',
    };

    return [tuesdaySession, wednesdaySession, thursdaySession, sundaySession];
  }, [
    athleteProfile.lactateThresholdPaceSec,
    athleteProfile.lactateThresholdHr,
    athleteProfile.vo2Max,
    stats.acwr,
    customCycle,
    blockWeek,
    workouts,
    garminConnected,
    workoutFeedbacks,
    targetHmPaceSec,
  ]);

  // Indicador de Evolução até a Meta da Meia Maratona (4:00/km)
  const halfMarathonProgress = useMemo(() => {
    const currentEstimatedHmPaceSec =
      athleteProfile.lactateThresholdPaceSec + 11;
    const targetSec = targetHmPaceSec;
    const gapSec = Math.max(0, currentEstimatedHmPaceSec - targetSec);
    const readinessPct = Math.min(
      100,
      Math.max(45, Math.round((targetSec / currentEstimatedHmPaceSec) * 100))
    );

    const formatRaceTime = (paceSec) => {
      const totalSec = Math.round(paceSec * 21.0975);
      const h = Math.floor(totalSec / 3600);
      const m = Math.floor((totalSec % 3600) / 60);
      const s = totalSec % 60;
      return `${h}h${String(m).padStart(2, '0')}m${String(s).padStart(
        2,
        '0'
      )}s`;
    };

    return {
      currentHmPace: formatPace(currentEstimatedHmPaceSec),
      targetHmPace: formatPace(targetSec),
      currentFinishStr: formatRaceTime(currentEstimatedHmPaceSec),
      targetFinishStr: formatRaceTime(targetSec),
      gapSec,
      readinessPct,
    };
  }, [athleteProfile.lactateThresholdPaceSec, targetHmPaceSec]);

  // Análise de Desacoplamento Aeróbico
  const decouplingAnalysis = useMemo(() => {
    if (!selectedWorkout || selectedWorkout.splits.length < 4) {
      return {
        firstHalfEff: '1.22',
        secondHalfEff: '1.19',
        driftPct: 2.5,
        status: 'Excelente',
      };
    }
    const mid = Math.floor(selectedWorkout.splits.length / 2);
    const firstPaces = selectedWorkout.splits.slice(0, mid);
    const secondPaces = selectedWorkout.splits.slice(mid);
    const firstHrs = selectedWorkout.splitHrs.slice(0, mid);
    const secondHrs = selectedWorkout.splitHrs.slice(mid);

    const avg = (arr) => arr.reduce((a, b) => a + b, 0) / arr.length;
    const speed1 = 1000 / avg(firstPaces);
    const speed2 = 1000 / avg(secondPaces);
    const eff1 = (speed1 / avg(firstHrs)) * 60;
    const eff2 = (speed2 / avg(secondHrs)) * 60;
    const driftPct = Number((((eff1 - eff2) / eff1) * 100).toFixed(1));

    return {
      firstHalfEff: eff1.toFixed(2),
      secondHalfEff: eff2.toFixed(2),
      driftPct,
      status:
        driftPct <= 3.5
          ? 'Base Aeróbica Sólida (<3.5%)'
          : driftPct <= 6.0
          ? 'Drift Moderado (3.5–6%)'
          : 'Alto Desacoplamento (>6%)',
    };
  }, [selectedWorkout]);

  // Limpar treinos enviados anteriormente pelo Stryde Coach no Intervals.icu / Garmin
  const handleCleanSentGarminWorkouts = async () => {
    const cleanId = (garminConfig.athleteId || '').trim();
    const cleanKey = (garminConfig.apiKey || '').trim();

    if (!cleanId || !cleanKey) {
      showToast(
        'Preencha e salve seu Athlete ID e API Key antes de limpar.',
        'error'
      );
      return;
    }

    setIsCleaningEvents(true);
    try {
      const authHeader = 'Basic ' + btoa(`API_KEY:${cleanKey}`);
      const oldest = new Date();
      oldest.setDate(oldest.getDate() - 30);
      const newest = new Date();
      newest.setDate(newest.getDate() + 90);

      const listRes = await fetch(
        `https://intervals.icu/api/v1/athlete/${encodeURIComponent(
          cleanId
        )}/events?oldest=${oldest.toISOString().slice(0, 10)}&newest=${newest
          .toISOString()
          .slice(0, 10)}`,
        {
          headers: {
            Authorization: authHeader,
            Accept: 'application/json',
          },
        }
      );

      if (!listRes.ok) {
        throw new Error(`HTTP ${listRes.status}`);
      }

      const events = await listRes.json();
      const strydeEvents = (Array.isArray(events) ? events : []).filter(
        (ev) =>
          (ev.name || '').includes('[Stryde Coach]') ||
          (ev.description || '').includes('Stryde Coach')
      );

      if (strydeEvents.length === 0) {
        showToast(
          'Nenhum treino do Stryde Coach encontrado no seu calendário Garmin.'
        );
        setIsCleaningEvents(false);
        return;
      }

      for (const ev of strydeEvents) {
        await fetch(
          `https://intervals.icu/api/v1/athlete/${encodeURIComponent(
            cleanId
          )}/events/${ev.id}`,
          {
            method: 'DELETE',
            headers: {
              Authorization: authHeader,
            },
          }
        );
      }

      showToast(
        `${strydeEvents.length} treino(s) removido(s) do Intervals.icu / Garmin!`
      );
    } catch (err) {
      console.error('Erro ao limpar eventos:', err);
      showToast(
        'Não foi possível remover os eventos agora. Verifique sua chave API.',
        'error'
      );
    } finally {
      setIsCleaningEvents(false);
    }
  };

  const isTodayFocusModel = mobileLayoutModel === 'today_focus';
  const isGarminProModel = mobileLayoutModel === 'garmin_pro';

  const todayRec = useMemo(() => {
    const dow = new Date().getDay(); // 0=Dom, 2=Ter, 4=Qui
    if (dow === 2) return recommendations[0];
    if (dow === 4) return recommendations[2];
    if (dow === 0) return recommendations[3];
    return recommendations[1] || recommendations[0];
  }, [recommendations]);

  // Sincroniza duração e intensidade padrão da calculadora com o treino recomendado do dia
  useEffect(() => {
    if (!todayRec) return;
    const parsedMin = parseInt(todayRec.duration, 10);
    const titleLower = (todayRec.title || '').toLowerCase();
    const intensity =
      titleLower.includes('tiro') || titleLower.includes('vo2')
        ? 'vo2'
        : titleLower.includes('limiar') ||
          titleLower.includes('21k') ||
          titleLower.includes('tempo')
        ? 'limiar'
        : titleLower.includes('longão')
        ? 'longao'
        : 'base';

    setNutritionInputs((prev) => ({
      ...prev,
      durationMin: !isNaN(parsedMin) ? parsedMin : prev.durationMin,
      workoutIntensity: intensity,
    }));
  }, [todayRec]);

  // Calculadora de Nutrição Pré & Intra-Treino + Hidratação
  const nutritionPlan = useMemo(() => {
    const hrs = nutritionInputs.durationMin / 60;
    const isHighIntensity =
      nutritionInputs.workoutIntensity === 'vo2' ||
      nutritionInputs.workoutIntensity === 'limiar';
    const isLongRun =
      nutritionInputs.workoutIntensity === 'longao' ||
      nutritionInputs.durationMin >= 75;

    // Recomendação Pré-Treino (30-60 min antes)
    const preCarbsG = isLongRun ? 55 : isHighIntensity ? 40 : 25;
    const preFluidMl = nutritionInputs.tempCelsius >= 26 ? 450 : 350;
    const preFoodSuggestion = isLongRun
      ? '2 fatias de pão branco + mel/geleia + 1 banana (60 min antes)'
      : isHighIntensity
      ? '1 banana + 1 colher de doce de leite ou 1 sachê de gel (35 min antes)'
      : '1 fruta leve ou 200ml de suco natural (30 min antes, opcional se correr < 45 min)';

    // Recomendação Intra-Treino
    const carbsPerHr =
      nutritionInputs.durationMin < 60
        ? 0
        : isLongRun
        ? 60
        : isHighIntensity
        ? 45
        : 30;
    const totalCarbs = Math.round(carbsPerHr * hrs);
    const gelsCount = Math.ceil(totalCarbs / 25);

    const baseFluid =
      nutritionInputs.sweatRate === 'baixo'
        ? 450
        : nutritionInputs.sweatRate === 'alto'
        ? 850
        : 650;
    const tempBonus = Math.max(0, (nutritionInputs.tempCelsius - 20) * 25);
    const fluidPerHr = baseFluid + tempBonus;
    const totalFluidMl = Math.round(fluidPerHr * hrs);
    const sodiumMgPerHr =
      nutritionInputs.sweatRate === 'alto'
        ? 750
        : nutritionInputs.tempCelsius > 26
        ? 600
        : 450;

    return {
      preCarbsG,
      preFluidMl,
      preFoodSuggestion,
      carbsPerHr,
      totalCarbs,
      gelsCount,
      fluidPerHr,
      totalFluidMl,
      sodiumMgPerHr,
    };
  }, [nutritionInputs]);

  const navTabs = [
    {
      id: 'dashboard',
      label: 'Início',
      fullLabel: 'Visão Geral & VO2 Máx',
      icon: Activity,
    },
    {
      id: 'recommendations',
      label: 'Treinos',
      fullLabel: 'Minha Metodologia & Treinos',
      icon: Sparkles,
    },
    {
      id: 'insights',
      label: 'Análise',
      fullLabel: 'Análise & Performance',
      icon: ShieldAlert,
    },
    { id: 'garmin', label: 'Garmin', fullLabel: 'Conexão Garmin', icon: Link2 },
  ];

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 font-sans selection:bg-emerald-500/30 pb-24 md:pb-12">
      {/* Toast de Notificação */}
      {toastMessage && (
        <div
          className={`fixed bottom-20 md:bottom-5 right-4 left-4 md:left-auto z-50 flex items-center gap-3 px-4 py-3 rounded-xl shadow-2xl border backdrop-blur-md transition-all ${
            toastMessage.type === 'error'
              ? 'bg-rose-950/90 border-rose-500/40 text-rose-200'
              : 'bg-emerald-950/90 border-emerald-500/40 text-emerald-200'
          }`}
        >
          {toastMessage.type === 'error' ? (
            <AlertTriangle className="w-5 h-5 text-rose-400 shrink-0" />
          ) : (
            <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
          )}
          <span className="text-sm font-medium">{toastMessage.text}</span>
        </div>
      )}

      {/* Cabeçalho Compacto & Mobile-First */}
      <header className="sticky top-0 z-30 bg-slate-950/90 backdrop-blur-xl border-b border-slate-800/80">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between h-14 sm:h-16 gap-2">
            {/* Logo e Título */}
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-emerald-400 to-teal-600 flex items-center justify-center shadow-lg shadow-emerald-500/20 shrink-0">
                <Footprints className="w-5 h-5 text-slate-950" />
              </div>
              <div className="truncate">
                <div className="flex items-center gap-1.5">
                  <h1 className="text-base sm:text-lg font-bold tracking-tight text-white truncate">
                    Stryde Coach
                  </h1>
                  <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                    <Cloud className="w-2.5 h-2.5" />
                    <span className="hidden sm:inline">
                      {cloudStatus === 'saving'
                        ? 'Salvando...'
                        : cloudStatus === 'saved'
                        ? 'Salvo no Gemini'
                        : 'Salvo no Aparelho'}
                    </span>
                  </span>
                </div>
                <p className="text-[11px] text-slate-400 truncate">
                  {lastSyncText}
                </p>
              </div>
            </div>

            {/* Botão de Sincronização Rápida */}
            <button
              onClick={() => syncFromIntervals(garminConfig, false)}
              disabled={isSyncing}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 active:scale-95 text-slate-950 text-xs font-bold shadow-lg shadow-emerald-500/20 transition-all cursor-pointer disabled:opacity-60 shrink-0"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`}
              />
              <span>{isSyncing ? 'Sincronizando' : 'Sincronizar'}</span>
            </button>
          </div>

          {/* Navegação por Abas (Desktop) */}
          <nav className="hidden md:flex items-center gap-1 overflow-x-auto pb-px no-scrollbar">
            {navTabs.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex items-center gap-2 px-4 py-3 text-sm font-medium border-b-2 whitespace-nowrap transition-all cursor-pointer ${
                    isActive
                      ? 'border-emerald-400 text-emerald-400'
                      : 'border-transparent text-slate-400 hover:text-slate-200 hover:border-slate-700'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  {tab.fullLabel}
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      {/* Barra de Navegação Inferior Fixa para Celular (Thumb-Zone) */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-slate-950/95 backdrop-blur-xl border-t border-slate-800 px-2 py-1.5">
        <div className="grid grid-cols-4 gap-1">
          {navTabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`flex flex-col items-center justify-center py-2 px-1 rounded-xl transition-all cursor-pointer ${
                  isActive
                    ? 'bg-emerald-500/15 text-emerald-400 font-bold'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Icon
                  className={`w-5 h-5 mb-0.5 ${
                    isActive ? 'text-emerald-400' : ''
                  }`}
                />
                <span className="text-[11px] leading-none">{tab.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Conteúdo Principal */}
      <main className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-4 sm:py-8">
        {/* ================= ABA 1: VISÃO GERAL & VO2 MÁX ================= */}
        {activeTab === 'dashboard' && (
          <div className="space-y-4 sm:space-y-6">
            {/* Destaque Exclusivo do Modelo 2 (Treino de Hoje no Topo do Celular) */}
            {isTodayFocusModel && todayRec && (
              <div className="bg-gradient-to-br from-emerald-950/80 via-slate-900 to-slate-900 border border-emerald-500/40 rounded-2xl p-4 sm:p-5 space-y-3 shadow-lg">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-400 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5" />
                    Treino Recomendado • {todayRec.day.split('(')[0]}
                  </span>
                  <button
                    onClick={() => setActiveTab('recommendations')}
                    className="text-[11px] font-semibold text-emerald-300 underline cursor-pointer"
                  >
                    Ver semana
                  </button>
                </div>
                <h2 className="text-lg font-bold text-white leading-snug">
                  {todayRec.title}
                </h2>
                <div className="grid grid-cols-3 gap-2 text-xs">
                  <div className="bg-slate-950/90 rounded-xl p-2.5 border border-slate-800">
                    <span className="text-[10px] text-slate-400 block">
                      Pace Alvo
                    </span>
                    <span className="font-bold text-emerald-400 text-xs sm:text-sm">
                      {todayRec.paceTarget.split(' ')[0]}
                    </span>
                  </div>
                  <div className="bg-slate-950/90 rounded-xl p-2.5 border border-slate-800">
                    <span className="text-[10px] text-slate-400 block">
                      Zona FC
                    </span>
                    <span className="font-bold text-rose-400 text-xs sm:text-sm">
                      {todayRec.hrTarget.split(' ')[0]} bpm
                    </span>
                  </div>
                  <div className="bg-slate-950/90 rounded-xl p-2.5 border border-slate-800">
                    <span className="text-[10px] text-slate-400 block">
                      Duração
                    </span>
                    <span className="font-bold text-white text-xs sm:text-sm">
                      {todayRec.duration}
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* Faixa Ultra-Compacta Exclusiva do Modelo 3 (Garmin Pro OLED) */}
            {isGarminProModel && (
              <div className="bg-zinc-950 border border-zinc-800 rounded-2xl p-3.5 flex items-center justify-between gap-2 text-xs">
                <div>
                  <span className="text-[10px] uppercase text-zinc-400 block">
                    Meta 21K (4:00/km)
                  </span>
                  <span className="font-bold text-emerald-400 text-sm">
                    {halfMarathonProgress.readinessPct}% pronto (
                    {halfMarathonProgress.currentHmPace}/km)
                  </span>
                </div>
                <div className="text-right">
                  <span className="text-[10px] uppercase text-zinc-400 block">
                    Semana Atual
                  </span>
                  <span className="font-bold text-white text-sm">
                    {stats.currentWeekKm} km
                  </span>
                </div>
              </div>
            )}

            {/* Cartões de KPI (Grade 2x2 otimizada para tela de celular) */}
            <div
              className={`grid ${
                isTodayFocusModel ? 'grid-cols-2' : 'grid-cols-2 lg:grid-cols-4'
              } gap-3 sm:gap-4`}
            >
              {/* KPI 1: VO2 Máx */}
              <div
                className={`${
                  isGarminProModel
                    ? 'bg-zinc-950 border-zinc-800 p-3.5'
                    : 'bg-slate-900/80 border-slate-800 p-4 sm:p-5'
                } border rounded-2xl flex flex-col justify-between`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[11px] font-medium text-slate-400 uppercase tracking-wider">
                    VO2 Máx
                  </span>
                  <button
                    onClick={() => {
                      setPhysioDraft({
                        vo2Max: String(athleteProfile.vo2Max),
                        ltPaceMin: String(
                          Math.floor(
                            athleteProfile.lactateThresholdPaceSec / 60
                          )
                        ),
                        ltPaceSec: String(
                          athleteProfile.lactateThresholdPaceSec % 60
                        ).padStart(2, '0'),
                        ltHr: String(athleteProfile.lactateThresholdHr),
                      });
                      setIsEditingPhysiology(!isEditingPhysiology);
                    }}
                    className="flex items-center gap-1 text-[10px] font-semibold text-emerald-400 bg-emerald-500/10 px-2 py-1 rounded-lg border border-emerald-500/20 cursor-pointer"
                  >
                    <Edit3 className="w-3 h-3" />
                    Ajustar
                  </button>
                </div>
                <div className="mt-2 flex items-baseline gap-1.5 flex-wrap">
                  <span className="text-2xl sm:text-3xl font-bold text-white">
                    {athleteProfile.vo2Max}
                  </span>
                  <span className="text-[11px] text-slate-400">mL/kg</span>
                </div>
                <p className="mt-1.5 text-[11px] text-emerald-400 flex items-center gap-1">
                  <TrendingUp className="w-3 h-3 shrink-0" />+
                  {athleteProfile.vo2Delta} (14d)
                </p>
              </div>

              {/* KPI 2: Limiar de Lactato */}
              <div
                className={`${
                  isGarminProModel
                    ? 'bg-zinc-950 border-zinc-800 p-3.5'
                    : 'bg-slate-900/80 border-slate-800 p-4 sm:p-5'
                } border rounded-2xl flex flex-col justify-between`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-medium text-slate-400 uppercase tracking-wider">
                    Limiar
                  </span>
                  <Zap className="w-4 h-4 text-amber-400" />
                </div>
                <div className="mt-2 flex items-baseline gap-1.5 flex-wrap">
                  <span className="text-2xl sm:text-3xl font-bold text-white">
                    {formatPace(athleteProfile.lactateThresholdPaceSec)}
                  </span>
                  <span className="text-[11px] text-slate-400">/km</span>
                </div>
                <p className="mt-1.5 text-[11px] font-semibold text-amber-400">
                  @ {athleteProfile.lactateThresholdHr} bpm
                </p>
              </div>

              {/* KPI 3: Volume & Pace Médio */}
              <div
                className={`${
                  isGarminProModel
                    ? 'bg-zinc-950 border-zinc-800 p-3.5'
                    : 'bg-slate-900/80 border-slate-800 p-4 sm:p-5'
                } border rounded-2xl flex flex-col justify-between`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-medium text-slate-400 uppercase tracking-wider">
                    Volume (45d)
                  </span>
                  <MapPin className="w-4 h-4 text-emerald-400" />
                </div>
                <div className="mt-2 flex items-baseline gap-1.5 flex-wrap">
                  <span className="text-2xl sm:text-3xl font-bold text-white">
                    {stats.totalKm}
                  </span>
                  <span className="text-xs text-slate-400">km</span>
                </div>
                <p className="mt-1.5 text-[11px] text-slate-400 truncate">
                  {stats.avgPace}/km • {stats.count} treinos
                </p>
              </div>

              {/* KPI 4: Prontidão & Carga */}
              <div
                className={`${
                  isGarminProModel
                    ? 'bg-zinc-950 border-zinc-800 p-3.5'
                    : 'bg-slate-900/80 border-slate-800 p-4 sm:p-5'
                } border rounded-2xl flex flex-col justify-between`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-medium text-slate-400 uppercase tracking-wider">
                    Carga ACWR
                  </span>
                  <BatteryCharging className="w-4 h-4 text-sky-400" />
                </div>
                <div className="mt-2 flex items-baseline gap-1.5 flex-wrap">
                  <span className="text-2xl sm:text-3xl font-bold text-white">
                    {stats.acwr}
                  </span>
                  <span
                    className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-full ${
                      stats.acwr <= 1.3
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'bg-rose-500/20 text-rose-300'
                    }`}
                  >
                    {stats.acwr <= 1.3 ? 'Ideal' : 'Alto'}
                  </span>
                </div>
                <p className="mt-1.5 text-[11px] text-slate-400 truncate">
                  HRV {athleteProfile.hrvMs}ms • {athleteProfile.restingHr}bpm
                </p>
              </div>
            </div>

            {/* Painel de Calibração Manual de VO2 Máx & Limiar Garmin */}
            {isEditingPhysiology && (
              <form
                onSubmit={handleSavePhysiology}
                className="bg-slate-900 border border-emerald-500/40 rounded-2xl p-5 space-y-4 shadow-xl"
              >
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-bold text-white">
                      Calibrar VO2 Máx & Limiar de Lactato do Relógio Garmin
                    </h3>
                    <p className="text-xs text-slate-400">
                      Insira os valores exibidos no seu Garmin Connect / relógio
                      para recalibrar todas as zonas e paces alvo.
                    </p>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">
                      VO2 Máx do Garmin (mL/kg/min)
                    </label>
                    <input
                      type="number"
                      step="0.1"
                      value={physioDraft.vo2Max}
                      onChange={(e) =>
                        setPhysioDraft({
                          ...physioDraft,
                          vo2Max: e.target.value,
                        })
                      }
                      className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2 text-sm text-white focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">
                      Pace do Limiar (min : seg /km)
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        min="2"
                        max="9"
                        value={physioDraft.ltPaceMin}
                        onChange={(e) =>
                          setPhysioDraft({
                            ...physioDraft,
                            ltPaceMin: e.target.value,
                          })
                        }
                        className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-emerald-500"
                      />
                      <span className="text-slate-400 font-bold">:</span>
                      <input
                        type="number"
                        min="0"
                        max="59"
                        value={physioDraft.ltPaceSec}
                        onChange={(e) =>
                          setPhysioDraft({
                            ...physioDraft,
                            ltPaceSec: e.target.value,
                          })
                        }
                        className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-emerald-500"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">
                      FC do Limiar de Lactato (bpm)
                    </label>
                    <input
                      type="number"
                      min="110"
                      max="220"
                      value={physioDraft.ltHr}
                      onChange={(e) =>
                        setPhysioDraft({ ...physioDraft, ltHr: e.target.value })
                      }
                      className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2 text-sm text-white focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setIsEditingPhysiology(false)}
                    className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-300 cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold cursor-pointer"
                  >
                    Salvar Calibração Garmin
                  </button>
                </div>
              </form>
            )}

            {/* Gráficos Principais */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              {/* Progressão de Volume Semanal */}
              <div className="lg:col-span-2 bg-slate-900/80 border border-slate-800 rounded-2xl p-6">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-6">
                  <div>
                    <h2 className="text-base font-semibold text-white">
                      Progressão de Volume Semanal (km) vs. Meta
                    </h2>
                    <p className="text-xs text-slate-400">
                      Semana atual: {stats.currentWeekKm} km (ciclo 3:1 • semana{' '}
                      {blockWeek})
                    </p>
                  </div>
                  <div className="text-xs font-medium px-3 py-1 rounded-lg bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                    VO2 Máx: {athleteProfile.vo2Max}
                  </div>
                </div>
                <div className="h-72 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={stats.weeklyProgress} barGap={6}>
                      <CartesianGrid
                        strokeDasharray="3 3"
                        stroke="#1e293b"
                        vertical={false}
                      />
                      <XAxis
                        dataKey="week"
                        stroke="#94a3b8"
                        fontSize={12}
                        tickLine={false}
                      />
                      <YAxis
                        stroke="#94a3b8"
                        fontSize={12}
                        tickLine={false}
                        axisLine={false}
                      />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#0f172a',
                          borderColor: '#334155',
                          borderRadius: '12px',
                          color: '#f8fafc',
                        }}
                      />
                      <Bar
                        dataKey="km"
                        name="Realizado (km)"
                        fill="#10b981"
                        radius={[6, 6, 0, 0]}
                      />
                      <Bar
                        dataKey="target"
                        name="Meta (km)"
                        fill="#334155"
                        radius={[6, 6, 0, 0]}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Distribuição por Zonas Cardíacas */}
              <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-6 flex flex-col justify-between">
                <div>
                  <h2 className="text-base font-semibold text-white">
                    Distribuição de Intensidade
                  </h2>
                  <p className="text-xs text-slate-400">
                    Baseada na FC Limiar ({athleteProfile.lactateThresholdHr}{' '}
                    bpm)
                  </p>
                </div>
                <div className="h-56 w-full my-2">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={stats.zoneDistribution}
                        dataKey="value"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        innerRadius={52}
                        outerRadius={80}
                        paddingAngle={4}
                      >
                        {stats.zoneDistribution.map((_, idx) => (
                          <Cell
                            key={idx}
                            fill={ZONE_COLORS[idx % ZONE_COLORS.length]}
                          />
                        ))}
                      </Pie>
                      <Tooltip
                        formatter={(val) => `${val}%`}
                        contentStyle={{
                          backgroundColor: '#0f172a',
                          borderColor: '#334155',
                          borderRadius: '10px',
                          color: '#f8fafc',
                        }}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <div className="space-y-1.5">
                  {stats.zoneDistribution.map((z, i) => (
                    <div
                      key={z.name}
                      className="flex items-center justify-between text-xs"
                    >
                      <span className="flex items-center gap-2 text-slate-300">
                        <span
                          className="w-2.5 h-2.5 rounded-full"
                          style={{ backgroundColor: ZONE_COLORS[i] }}
                        />
                        {z.name}
                      </span>
                      <span className="font-semibold text-white">
                        {z.value}%
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Evolução da Eficiência Cardíaca */}
            <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-6">
                <div>
                  <h2 className="text-base font-semibold text-white">
                    Eficiência Cardíaca (Pace vs. Frequência Cardíaca Média)
                  </h2>
                  <p className="text-xs text-slate-400">
                    Menor pace com menor FC indica evolução direta no Limiar de
                    Lactato e VO2 Máx
                  </p>
                </div>
              </div>
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={efficiencyChartData}>
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke="#1e293b"
                      vertical={false}
                    />
                    <XAxis
                      dataKey="date"
                      stroke="#94a3b8"
                      fontSize={12}
                      tickLine={false}
                    />
                    <YAxis
                      yAxisId="left"
                      stroke="#10b981"
                      fontSize={12}
                      domain={['auto', 'auto']}
                      tickLine={false}
                      axisLine={false}
                      label={{
                        value: 'Pace (min/km)',
                        angle: -90,
                        position: 'insideLeft',
                        fill: '#10b981',
                        fontSize: 11,
                      }}
                    />
                    <YAxis
                      yAxisId="right"
                      orientation="right"
                      stroke="#f59e0b"
                      fontSize={12}
                      domain={[125, 195]}
                      tickLine={false}
                      axisLine={false}
                      label={{
                        value: 'FC Média (bpm)',
                        angle: 90,
                        position: 'insideRight',
                        fill: '#f59e0b',
                        fontSize: 11,
                      }}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#0f172a',
                        borderColor: '#334155',
                        borderRadius: '12px',
                        color: '#f8fafc',
                      }}
                    />
                    <Area
                      yAxisId="left"
                      type="monotone"
                      dataKey="paceMinPerKm"
                      name="Pace (min/km)"
                      stroke="#10b981"
                      fill="#10b981"
                      fillOpacity={0.15}
                      strokeWidth={2.5}
                    />
                    <Line
                      yAxisId="right"
                      type="monotone"
                      dataKey="avgHr"
                      name="FC Média (bpm)"
                      stroke="#f59e0b"
                      strokeWidth={2.5}
                      dot={{ r: 4, fill: '#f59e0b' }}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        )}

        {/* ================= ABA 2: MINHA METODOLOGIA & RECOMENDAÇÕES ================= */}
        {activeTab === 'recommendations' && (
          <div className="space-y-6">
            {/* Painel Exclusivo da Minha Metodologia */}
            <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-6 space-y-5">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-800 pb-4">
                <div>
                  <h2 className="text-lg font-bold text-white flex items-center gap-2">
                    <Sliders className="w-5 h-5 text-emerald-400" />
                    Minha Metodologia Personalizada (21K + Academia)
                  </h2>
                  <p className="text-xs text-slate-400 mt-1">
                    Paces calibrados pelo seu Limiar de Lactato (
                    {formatPace(athleteProfile.lactateThresholdPaceSec)}/km),
                    VO2 Máx ({athleteProfile.vo2Max}) e suas corridas recentes
                  </p>
                </div>
              </div>

              <div className="bg-slate-950/80 border border-emerald-500/30 rounded-2xl p-5 space-y-5">
                {/* Objetivo Principal Editável */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 pb-4">
                  <div className="flex-1">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-400">
                      Objetivo Principal (Editável)
                    </span>
                    {isEditingGoal ? (
                      <div className="flex flex-wrap items-center gap-2 mt-1.5">
                        <input
                          type="text"
                          value={goalDraft}
                          onChange={(e) => setGoalDraft(e.target.value)}
                          className="flex-1 min-w-[240px] bg-slate-900 border border-emerald-500/50 rounded-xl px-3 py-2 text-sm text-white focus:outline-none"
                        />
                        <button
                          onClick={() => {
                            const finalGoal = goalDraft.trim() || customGoal;
                            setCustomGoal(finalGoal);
                            setIsEditingGoal(false);
                            persistToCloud({
                              garminConfig,
                              athleteProfile,
                              customGoal: finalGoal,
                              customCycle,
                              blockWeek,
                            });
                            showToast('Objetivo principal atualizado e salvo!');
                          }}
                          className="px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold cursor-pointer"
                        >
                          Salvar
                        </button>
                      </div>
                    ) : (
                      <p className="text-sm sm:text-base font-semibold text-white mt-0.5">
                        {customGoal}
                      </p>
                    )}
                  </div>
                  {!isEditingGoal && (
                    <button
                      onClick={() => {
                        setGoalDraft(customGoal);
                        setIsEditingGoal(true);
                      }}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs text-slate-300 cursor-pointer shrink-0"
                    >
                      <Edit3 className="w-3.5 h-3.5 text-emerald-400" />
                      Editar Objetivo
                    </button>
                  )}
                </div>

                {/* Termômetro de Progresso até a Meta da Meia Maratona (4:00/km) */}
                <div className="bg-slate-900/90 border border-emerald-500/25 rounded-xl p-4 space-y-2.5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <span className="text-xs font-bold text-white">
                        Meta Meia Maratona (21K):{' '}
                        {halfMarathonProgress.targetHmPace}/km (
                        {halfMarathonProgress.targetFinishStr})
                      </span>
                      <p className="text-[11px] text-slate-400">
                        Estimativa atual pelo seu Limiar:{' '}
                        <strong className="text-slate-200">
                          {halfMarathonProgress.currentHmPace}/km
                        </strong>{' '}
                        ({halfMarathonProgress.currentFinishStr}) • Diferença:{' '}
                        <strong className="text-amber-400">
                          {halfMarathonProgress.gapSec} seg/km
                        </strong>
                      </p>
                    </div>
                    <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-400 self-start sm:self-center">
                      {halfMarathonProgress.readinessPct}% da meta
                    </span>
                  </div>
                  <div className="w-full h-2.5 bg-slate-800 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-emerald-500 to-teal-400 rounded-full transition-all duration-500"
                      style={{ width: `${halfMarathonProgress.readinessPct}%` }}
                    />
                  </div>
                </div>

                {/* Feedback Rápido do Último Treino (PSE) para Ajuste Automático */}
                {workouts[0] && (
                  <div className="bg-slate-900/90 border border-slate-800 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <span className="text-xs font-bold text-white block">
                        Como foi seu último treino ({workouts[0].title})?
                      </span>
                      <span className="text-[11px] text-slate-400">
                        Se marcar &ldquo;Pesado / Pernas Cansadas&rdquo;, os
                        treinos abaixo aliviam automaticamente.
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      {[
                        {
                          id: 'facil',
                          label: 'Fácil',
                          activeClass:
                            'bg-emerald-500 text-slate-950 border-emerald-400 font-bold',
                        },
                        {
                          id: 'moderado',
                          label: 'Moderado',
                          activeClass:
                            'bg-amber-500 text-slate-950 border-amber-400 font-bold',
                        },
                        {
                          id: 'pesado',
                          label: 'Pesado',
                          activeClass:
                            'bg-rose-500 text-white border-rose-400 font-bold',
                        },
                      ].map((opt) => {
                        const isSelectedFb =
                          workoutFeedbacks[workouts[0].id] === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() =>
                              handleSetWorkoutFeedback(workouts[0].id, opt.id)
                            }
                            className={`px-3 py-1.5 rounded-lg text-xs border transition-all cursor-pointer ${
                              isSelectedFb
                                ? opt.activeClass
                                : 'bg-slate-950 border-slate-700 text-slate-300 hover:border-slate-500'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Controles do Ciclo Mensal e Bloco 3:1 */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-400 mb-2">
                      Ciclo Mensal Atual (Alternância de Proporção)
                    </label>
                    <div className="grid grid-cols-3 gap-2">
                      {[
                        {
                          id: 'polarizado',
                          title: 'Mês 1: Polarizado',
                          desc: '80% Leve / 20% Forte',
                        },
                        {
                          id: 'limiar',
                          title: 'Mês 2: Limiar',
                          desc: '70% Z2 / 25% Z4 / 5% Z5',
                        },
                        {
                          id: 'especifico_hm',
                          title: 'Mês 3: 21K',
                          desc: '75% Z2 / 15% Z3 / 10% Z4',
                        },
                      ].map((c) => (
                        <button
                          key={c.id}
                          onClick={() => {
                            setCustomCycle(c.id);
                            persistToCloud({
                              garminConfig,
                              athleteProfile,
                              customGoal,
                              customCycle: c.id,
                              blockWeek,
                            });
                          }}
                          className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                            customCycle === c.id
                              ? 'bg-emerald-500/15 border-emerald-500 text-white'
                              : 'bg-slate-900 border-slate-800 text-slate-400 hover:border-slate-700'
                          }`}
                        >
                          <span className="block text-xs font-bold">
                            {c.title}
                          </span>
                          <span className="block text-[10px] opacity-80 mt-0.5">
                            {c.desc}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-400 mb-2">
                      Progressão 3:1 (3 Semanas Sobe + 1 Semana Reduz 25%)
                    </label>
                    <div className="grid grid-cols-4 gap-2">
                      {[
                        { w: 1, label: 'Sem 1', sub: 'Base 100%' },
                        { w: 2, label: 'Sem 2', sub: 'Carga +8%' },
                        { w: 3, label: 'Sem 3', sub: 'Pico +16%' },
                        { w: 4, label: 'S4 Rec', sub: 'Reduz -25%' },
                      ].map((b) => (
                        <button
                          key={b.w}
                          onClick={() => {
                            setBlockWeek(b.w);
                            persistToCloud({
                              garminConfig,
                              athleteProfile,
                              customGoal,
                              customCycle,
                              blockWeek: b.w,
                            });
                          }}
                          className={`p-2.5 rounded-xl border text-center transition-all cursor-pointer ${
                            blockWeek === b.w
                              ? b.w === 4
                                ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                                : 'bg-emerald-500/15 border-emerald-500 text-white'
                              : 'bg-slate-900 border-slate-800 text-slate-400 hover:border-slate-700'
                          }`}
                        >
                          <span className="block text-xs font-bold">
                            {b.label}
                          </span>
                          <span className="block text-[10px] opacity-80 mt-0.5">
                            {b.sub}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Mapa Semanal Integrado com a Academia */}
                <div className="bg-slate-900/90 border border-slate-800 rounded-xl p-3.5">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 block mb-2">
                    Sincronização Semanal Corrida × Academia
                  </span>
                  <div className="grid grid-cols-2 sm:grid-cols-7 gap-2 text-[11px]">
                    {[
                      { day: 'Seg', gym: 'Costas', run: 'OFF / Soltura' },
                      { day: 'Ter', gym: 'Calistenia', run: 'Qualidade #1' },
                      { day: 'Qua', gym: 'Descanso Acad.', run: 'Rodagem Z2' },
                      { day: 'Qui', gym: 'Peito', run: 'Qualidade #2' },
                      { day: 'Sex', gym: 'Perna (Foco)', run: 'OFF Corrida' },
                      { day: 'Sáb', gym: 'Abdômen', run: 'Rodagem Z2' },
                      { day: 'Dom', gym: 'Descanso', run: 'Longão 21K' },
                    ].map((item) => (
                      <div
                        key={item.day}
                        className={`p-2 rounded-lg border ${
                          item.day === 'Sex'
                            ? 'bg-amber-500/10 border-amber-500/30'
                            : item.day === 'Ter' ||
                              item.day === 'Qui' ||
                              item.day === 'Dom'
                            ? 'bg-emerald-500/10 border-emerald-500/30'
                            : 'bg-slate-950 border-slate-800'
                        }`}
                      >
                        <span className="font-bold text-white block">
                          {item.day}
                        </span>
                        <span className="text-slate-400 block truncate">
                          Acad: {item.gym}
                        </span>
                        <span className="text-emerald-300 font-medium block truncate">
                          {item.run}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {/* Cards de Treinos Recomendados */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {recommendations.map((rec, idx) => (
                <div
                  key={idx}
                  className="bg-slate-900/80 border border-slate-800 hover:border-emerald-500/40 rounded-2xl p-6 flex flex-col justify-between transition-all"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-3">
                      <span className="text-xs font-bold uppercase tracking-wider text-emerald-400">
                        {rec.day}
                      </span>
                      <span className="text-[11px] font-medium px-2.5 py-1 rounded-full bg-slate-800 text-slate-300">
                        {rec.tag}
                      </span>
                    </div>
                    <h3 className="text-lg font-bold text-white">
                      {rec.title}
                    </h3>
                    <p className="text-xs text-slate-300 mt-2 leading-relaxed">
                      {rec.description}
                    </p>

                    {/* Benefícios Fisiológicos da Sessão */}
                    <div className="mt-4 space-y-2 bg-slate-950/70 border border-slate-800/80 rounded-xl p-3.5">
                      <div className="text-xs">
                        <span className="font-semibold text-purple-400">
                          Ganho VO2 Máx:{' '}
                        </span>
                        <span className="text-slate-300">{rec.vo2Gain}</span>
                      </div>
                      <div className="text-xs">
                        <span className="font-semibold text-amber-400">
                          Ganho Limiar Lactato:{' '}
                        </span>
                        <span className="text-slate-300">{rec.ltGain}</span>
                      </div>
                    </div>
                  </div>

                  <div className="mt-5 pt-4 border-t border-slate-800/80 space-y-4">
                    <div className="grid grid-cols-3 gap-2 text-xs">
                      <div className="bg-slate-950 rounded-xl p-2.5 border border-slate-800/80">
                        <span className="text-slate-400 block text-[11px]">
                          Pace Alvo
                        </span>
                        <span className="font-bold text-emerald-400 mt-0.5 block">
                          {rec.paceTarget}
                        </span>
                      </div>
                      <div className="bg-slate-950 rounded-xl p-2.5 border border-slate-800/80">
                        <span className="text-slate-400 block text-[11px]">
                          Zona FC
                        </span>
                        <span className="font-bold text-rose-400 mt-0.5 block">
                          {rec.hrTarget}
                        </span>
                      </div>
                      <div className="bg-slate-950 rounded-xl p-2.5 border border-slate-800/80">
                        <span className="text-slate-400 block text-[11px]">
                          Duração
                        </span>
                        <span className="font-bold text-white mt-0.5 block">
                          {rec.duration}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ================= ABA 3: ANÁLISE & PERFORMANCE ================= */}
        {activeTab === 'insights' && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Monitor de Fadiga & Risco de Lesão (ACWR + HRV) */}
              <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-6 space-y-5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center text-rose-400">
                      <ShieldAlert className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="text-base font-bold text-white">
                        Monitor de Fadiga & Risco de Lesão
                      </h3>
                      <p className="text-xs text-slate-400">
                        Relação Carga Aguda : Crônica + HRV
                      </p>
                    </div>
                  </div>
                  <span
                    className={`px-2.5 py-1 rounded-full text-xs font-semibold ${
                      stats.acwr <= 1.3
                        ? 'bg-emerald-500/15 text-emerald-400'
                        : 'bg-rose-500/15 text-rose-400'
                    }`}
                  >
                    {stats.acwr <= 1.3 ? 'Zona Segura' : 'Alerta de Sobrecarga'}
                  </span>
                </div>

                {/* Barra Visual ACWR */}
                <div className="space-y-2">
                  <div className="flex justify-between text-xs">
                    <span className="text-slate-400">Índice ACWR Atual:</span>
                    <span className="font-bold text-white">
                      {stats.acwr} (Ideal: 0.80 – 1.30)
                    </span>
                  </div>
                  <div className="w-full h-3 bg-slate-800 rounded-full overflow-hidden flex">
                    <div
                      className="w-[35%] bg-sky-500/70"
                      title="Destreino (<0.8)"
                    />
                    <div
                      className="w-[40%] bg-emerald-500"
                      title="Zona Ideal (0.8 - 1.3)"
                    />
                    <div
                      className="w-[25%] bg-rose-500"
                      title="Risco de Sobrecarga (>1.3)"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div className="bg-slate-950 border border-slate-800 rounded-xl p-3">
                    <span className="text-slate-400 block">
                      HRV Noturno (Garmin)
                    </span>
                    <span className="text-base font-bold text-emerald-400 mt-0.5 block">
                      {athleteProfile.hrvMs} ms (Equilibrado)
                    </span>
                  </div>
                  <div className="bg-slate-950 border border-slate-800 rounded-xl p-3">
                    <span className="text-slate-400 block">FC de Repouso</span>
                    <span className="text-base font-bold text-white mt-0.5 block">
                      {athleteProfile.restingHr} bpm
                    </span>
                  </div>
                </div>
              </div>

              {/* Análise de Desacoplamento Aeróbico */}
              <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-6 space-y-5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400">
                      <Gauge className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="text-base font-bold text-white">
                        Desacoplamento Aeróbico (Cardiac Drift)
                      </h3>
                      <p className="text-xs text-slate-400">
                        Eficiência 1ª metade vs. 2ª metade do último treino
                      </p>
                    </div>
                  </div>
                  <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-500/15 text-emerald-400">
                    {decouplingAnalysis.driftPct}% Drift
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div className="bg-slate-950 border border-slate-800 rounded-xl p-3">
                    <span className="text-slate-400 block">
                      Eficiência 1ª Metade
                    </span>
                    <span className="text-base font-bold text-white mt-0.5 block">
                      {decouplingAnalysis.firstHalfEff} EF
                    </span>
                  </div>
                  <div className="bg-slate-950 border border-slate-800 rounded-xl p-3">
                    <span className="text-slate-400 block">
                      Eficiência 2ª Metade
                    </span>
                    <span className="text-base font-bold text-emerald-400 mt-0.5 block">
                      {decouplingAnalysis.secondHalfEff} EF
                    </span>
                  </div>
                </div>

                <p className="text-xs text-slate-300 bg-slate-950/70 border border-slate-800 rounded-xl p-3">
                  <strong>Diagnóstico:</strong> {decouplingAnalysis.status}. Um
                  drift abaixo de 5% em rodagens de 60–90 min confirma excelente
                  resistência aeróbica para sustentar o ritmo na Meia Maratona.
                </p>
              </div>
            </div>

            {/* Calculadora de Nutrição Pré & Intra-Treino + Hidratação */}
            <div className="bg-gradient-to-br from-slate-900 via-slate-900 to-emerald-950/30 border border-emerald-500/30 rounded-2xl p-5 sm:p-6 space-y-5 shadow-xl">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 pb-4">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
                    <Droplets className="w-5 h-5" />
                  </div>
                  <div>
                    <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-400 block">
                      Protocolo Adaptado ao Treino de Hoje
                    </span>
                    <h3 className="text-base font-bold text-white">
                      Nutrição Pré & Intra-Treino + Hidratação
                    </h3>
                  </div>
                </div>
                {todayRec && (
                  <span className="text-[11px] font-semibold px-3 py-1.5 rounded-xl bg-slate-950 border border-slate-800 text-slate-200 self-start sm:self-center">
                    Baseado em:{' '}
                    <strong className="text-emerald-400">
                      {todayRec.title}
                    </strong>
                  </span>
                )}
              </div>

              {/* Controles Rápidos */}
              <div className="grid grid-cols-1 md:grid-cols-4 gap-3.5">
                <div className="bg-slate-950/80 border border-slate-800 rounded-xl p-3">
                  <label className="block text-[11px] font-medium text-slate-400 mb-1.5">
                    Tipo de Sessão
                  </label>
                  <select
                    value={nutritionInputs.workoutIntensity}
                    onChange={(e) =>
                      setNutritionInputs({
                        ...nutritionInputs,
                        workoutIntensity: e.target.value,
                      })
                    }
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-white focus:outline-none focus:border-emerald-500"
                  >
                    <option value="base">Rodagem Base Z2</option>
                    <option value="vo2">Tiros VO2 Máx</option>
                    <option value="limiar">Limiar / Ritmo 21K</option>
                    <option value="longao">Longão Semanal</option>
                  </select>
                </div>

                <div className="bg-slate-950/80 border border-slate-800 rounded-xl p-3">
                  <label className="block text-[11px] font-medium text-slate-400 mb-1.5">
                    Duração:{' '}
                    <strong className="text-white">
                      {nutritionInputs.durationMin} min
                    </strong>
                  </label>
                  <input
                    type="range"
                    min="30"
                    max="180"
                    step="5"
                    value={nutritionInputs.durationMin}
                    onChange={(e) =>
                      setNutritionInputs({
                        ...nutritionInputs,
                        durationMin: Number(e.target.value),
                      })
                    }
                    className="w-full accent-emerald-500 cursor-pointer"
                  />
                </div>

                <div className="bg-slate-950/80 border border-slate-800 rounded-xl p-3">
                  <label className="block text-[11px] font-medium text-slate-400 mb-1.5">
                    Clima:{' '}
                    <strong className="text-white">
                      {nutritionInputs.tempCelsius}°C
                    </strong>
                  </label>
                  <input
                    type="range"
                    min="12"
                    max="38"
                    step="1"
                    value={nutritionInputs.tempCelsius}
                    onChange={(e) =>
                      setNutritionInputs({
                        ...nutritionInputs,
                        tempCelsius: Number(e.target.value),
                      })
                    }
                    className="w-full accent-emerald-500 cursor-pointer"
                  />
                </div>

                <div className="bg-slate-950/80 border border-slate-800 rounded-xl p-3">
                  <label className="block text-[11px] font-medium text-slate-400 mb-1.5">
                    Suor
                  </label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {[
                      { id: 'baixo', label: 'Leve' },
                      { id: 'medio', label: 'Médio' },
                      { id: 'alto', label: 'Forte' },
                    ].map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() =>
                          setNutritionInputs({
                            ...nutritionInputs,
                            sweatRate: s.id,
                          })
                        }
                        className={`py-1 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                          nutritionInputs.sweatRate === s.id
                            ? 'bg-emerald-500/20 border-emerald-500 text-emerald-300'
                            : 'bg-slate-900 border-slate-800 text-slate-400'
                        }`}
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Cartões Pré-Treino e Intra-Treino Lado a Lado */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Bloco 1: Pré-Treino */}
                <div className="bg-slate-950 border border-amber-500/30 rounded-2xl p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase tracking-wider text-amber-400 flex items-center gap-1.5">
                      <Flame className="w-4 h-4" />
                      1. Pré-Treino (30–60 min antes)
                    </span>
                    <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-300">
                      {nutritionPlan.preCarbsG}g Carbo •{' '}
                      {nutritionPlan.preFluidMl}ml Água
                    </span>
                  </div>
                  <p className="text-xs text-slate-200 leading-relaxed">
                    <strong>Sugestão prática:</strong>{' '}
                    {nutritionPlan.preFoodSuggestion}
                  </p>
                </div>

                {/* Bloco 2: Intra-Treino */}
                <div className="bg-slate-950 border border-sky-500/30 rounded-2xl p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase tracking-wider text-sky-400 flex items-center gap-1.5">
                      <Droplets className="w-4 h-4" />
                      2. Intra-Treino (Durante a Corrida)
                    </span>
                    <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-sky-500/15 text-sky-300">
                      {nutritionPlan.totalFluidMl}ml total (
                      {nutritionPlan.fluidPerHr}ml/h)
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-xs pt-0.5">
                    <div className="bg-slate-900/90 rounded-xl p-2 border border-slate-800">
                      <span className="text-[10px] text-slate-400 block">
                        Carbo Total
                      </span>
                      <span className="font-bold text-white">
                        {nutritionPlan.totalCarbs === 0
                          ? 'Só água'
                          : `${nutritionPlan.totalCarbs}g (${nutritionPlan.gelsCount} gel)`}
                      </span>
                    </div>
                    <div className="bg-slate-900/90 rounded-xl p-2 border border-slate-800">
                      <span className="text-[10px] text-slate-400 block">
                        Ritmo Carbo
                      </span>
                      <span className="font-bold text-amber-400">
                        {nutritionPlan.carbsPerHr}g / hora
                      </span>
                    </div>
                    <div className="bg-slate-900/90 rounded-xl p-2 border border-slate-800">
                      <span className="text-[10px] text-slate-400 block">
                        Eletrólitos
                      </span>
                      <span className="font-bold text-emerald-400">
                        {nutritionPlan.sodiumMgPerHr}mg Na/h
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ================= ABA 4: CONEXÃO GARMIN (VIA INTERVALS.ICU) ================= */}
        {activeTab === 'garmin' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 bg-slate-900/80 border border-slate-800 rounded-2xl p-6">
              <div className="flex items-center gap-3 border-b border-slate-800 pb-4 mb-6">
                <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
                  <Link2 className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-lg font-bold text-white">
                    Conectar Garmin Connect (via Intervals.icu)
                  </h2>
                  <p className="text-xs text-slate-400">
                    Suas chaves ficam salvas no dispositivo e sincronizam
                    automaticamente ao abrir
                  </p>
                </div>
              </div>

              <form onSubmit={handleSaveGarminKeys} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                    Athlete ID (Intervals.icu)
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Ex: i123456"
                    value={garminConfig.athleteId}
                    onChange={(e) =>
                      setGarminConfig({
                        ...garminConfig,
                        athleteId: e.target.value,
                      })
                    }
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                    Personal API Key
                  </label>
                  <input
                    type="password"
                    required
                    placeholder="Cole sua API Key gerada em Settings -> Developer Settings"
                    value={garminConfig.apiKey}
                    onChange={(e) =>
                      setGarminConfig({
                        ...garminConfig,
                        apiKey: e.target.value,
                      })
                    }
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                  {[
                    {
                      key: 'autoSyncOnOpen',
                      label: 'Sincronizar ao abrir o app',
                    },
                    { key: 'syncHRV', label: 'Importar HRV & FC de Repouso' },
                  ].map((item) => (
                    <label
                      key={item.key}
                      className="flex items-center gap-2.5 p-3 rounded-xl bg-slate-950 border border-slate-800 cursor-pointer text-xs text-slate-300"
                    >
                      <input
                        type="checkbox"
                        checked={garminConfig[item.key]}
                        onChange={(e) =>
                          setGarminConfig({
                            ...garminConfig,
                            [item.key]: e.target.checked,
                          })
                        }
                        className="rounded text-emerald-500 focus:ring-0 bg-slate-900 border-slate-700"
                      />
                      {item.label}
                    </label>
                  ))}
                </div>

                <div className="pt-3">
                  <button
                    type="submit"
                    disabled={isSyncing}
                    className="w-full py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-sm shadow-lg shadow-emerald-500/20 transition-all cursor-pointer disabled:opacity-60"
                  >
                    {isSyncing
                      ? 'Conectando e Buscando Corridas...'
                      : 'Salvar & Sincronizar Agora'}
                  </button>
                </div>
              </form>
            </div>

            {/* Guia Rápido de Como Obter as Chaves */}
            <div className="lg:col-span-5 bg-slate-900/80 border border-slate-800 rounded-2xl p-6 space-y-4">
              <h3 className="text-base font-bold text-white">
                Como conectar em 3 passos
              </h3>
              <ol className="space-y-3 text-xs text-slate-300 leading-relaxed list-decimal list-inside">
                <li>
                  Acesse <strong>intervals.icu</strong> e conecte sua conta
                  normal do <strong>Garmin Connect</strong>.
                </li>
                <li>
                  No menu lateral esquerdo, clique em <strong>Settings</strong>{' '}
                  e role até o final na seção{' '}
                  <strong>Developer Settings</strong>.
                </li>
                <li>
                  Copie seu <strong>Athlete ID</strong> (ex:{' '}
                  <code className="text-emerald-400">i123456</code>) e gere sua{' '}
                  <strong>API Key</strong> para colar ao lado.
                </li>
              </ol>

              {/* Limpeza de treinos enviados anteriormente */}
              <div className="bg-rose-500/10 border border-rose-500/25 rounded-xl p-4 space-y-3">
                <div className="text-xs text-rose-200 leading-relaxed">
                  <strong>Limpar treinos enviados anteriormente:</strong> Remove
                  automaticamente do seu calendário Intervals.icu/Garmin
                  qualquer treino agendado pelo <code>[Stryde Coach]</code>.
                </div>
                <button
                  type="button"
                  onClick={handleCleanSentGarminWorkouts}
                  disabled={isCleaningEvents}
                  className="w-full flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/40 text-rose-200 text-xs font-semibold transition-all cursor-pointer disabled:opacity-60"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  {isCleaningEvents
                    ? 'Removendo treinos do Garmin...'
                    : 'Apagar Treinos Já Enviados ao Garmin'}
                </button>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
