
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { 
  ChevronLeft, 
  Play, 
  Plus, 
  Sparkles, 
  Upload,
  Timer,
  Home,
  Trash2,
  RefreshCw,
  X,
  Music as MusicIcon,
  Zap,
  Activity,
  Eye,
  EyeOff,
  Image as ImageIcon
} from 'lucide-react';
import { AppState, Challenge, Round, Step, WordSlot } from './types';
import { generateWordsForTheme } from './services/geminiService';

const DEFAULT_CHALLENGE: Challenge = {
  name: "Thử thách Nhịp Điệu",
  description: "Đọc đúng từ theo nhịp nhạc!",
  rounds: Array.from({ length: 5 }, (_, i) => ({
    id: i + 1,
    theme: ["Trái cây", "Động vật", "Màu sắc", "Đồ vật", "Nghề nghiệp"][i],
    slots: Array.from({ length: 8 }, (_, j) => ({
      id: j + 1,
      word: "",
      imageUrl: ""
    }))
  }))
};

/**
 * Chuyển đổi MM:SS:FF sang Giây (Mặc định 30fps)
 */
const f = (s: number, frames: number) => s + (frames / 30);

const ROUND_SEQUENCES = [
  { // Round 1
    intro: [f(0,0), f(0,10), f(0,18), f(1,2), f(1,10), f(1,18), f(2,1), f(2,9)],
    active: [f(2,17), f(3,1), f(3,9), f(3,17), f(4,1), f(4,9), f(4,17), f(5,0)]
  },
  { // Round 2
    intro: [f(5,7), f(5,15), f(5,23), f(6,7), f(6,15), f(6,22), f(7,6), f(7,14)],
    active: [f(7,22), f(8,6), f(8,14), f(8,22), f(9,6), f(9,13), f(9,22), f(10,6)]
  },
  { // Round 3
    intro: [f(10,13), f(10,22), f(11,5), f(11,13), f(11,20), f(12,4), f(12,11), f(12,20)],
    active: [f(13,4), f(13,12), f(13,20), f(14,3), f(14,11), f(14,19), f(15,3), f(15,11)]
  },
  { // Round 4
    intro: [f(15,18), f(16,3), f(16,9), f(16,18), f(17,2), f(17,9), f(17,18), f(18,1)],
    active: [f(18,10), f(18,18), f(19,2), f(19,10), f(19,17), f(20,2), f(20,8), f(20,17)]
  },
  { // Round 5
    intro: [f(20,23), f(21,9), f(21,16), f(21,23), f(22,6), f(22,15), f(22,22), f(23,5)],
    active: [f(23,13), f(23,21), f(24,5), f(24,13), f(24,20), f(25,5), f(25,12), f(25,20)]
  }
];

export default function App() {
  const [state, setState] = useState<AppState>('HOME');
  const [currentChallenge, setCurrentChallenge] = useState<Challenge>(DEFAULT_CHALLENGE);
  const [activeRoundIdx, setActiveRoundIdx] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [showWords, setShowWords] = useState(true);
  const [bgUrl, setBgUrl] = useState<string>('');
  
  const [gamePhase, setGamePhase] = useState<'IDLE' | 'INTRO' | 'ACTIVE'>('IDLE');
  const [introVisibleCount, setIntroVisibleCount] = useState(0);
  const [isPulsing, setIsPulsing] = useState(false);
  const [gameProgress, setGameProgress] = useState({ round: 0, slot: -1 });
  const [bpm, setBpm] = useState(92); 
  const [loadingAI, setLoadingAI] = useState(false);
  const [musicBuffer, setMusicBuffer] = useState<AudioBuffer | null>(null);
  const [musicName, setMusicName] = useState<string>("");

  const audioContext = useRef<AudioContext | null>(null);
  const musicSource = useRef<AudioBufferSourceNode | null>(null);
  const startTimeRef = useRef<number>(0);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const musicInputRef = useRef<HTMLInputElement>(null);
  const bgInputRef = useRef<HTMLInputElement>(null);
  const uploadTarget = useRef<{round: number, slot: number} | null>(null);
  const animationFrameRef = useRef<number | null>(null);

  const initAudio = () => {
    if (!audioContext.current) {
      audioContext.current = new (window.AudioContext || (window as any).webkitAudioContext)({ sampleRate: 44100 });
    }
    if (audioContext.current.state === 'suspended') {
      audioContext.current.resume();
    }
  };

  const playTick = useCallback((frequency = 150, volume = 0.1) => {
    if (!audioContext.current) return;
    const osc = audioContext.current.createOscillator();
    const gain = audioContext.current.createGain();
    osc.connect(gain);
    gain.connect(audioContext.current.destination);
    
    osc.frequency.setValueAtTime(frequency, audioContext.current.currentTime);
    osc.frequency.exponentialRampToValueAtTime(40, audioContext.current.currentTime + 0.1);
    gain.gain.setValueAtTime(volume, audioContext.current.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audioContext.current.currentTime + 0.1);
    
    osc.start();
    osc.stop(audioContext.current.currentTime + 0.1);

    setIsPulsing(true);
    setTimeout(() => setIsPulsing(false), 80);
  }, []);

  const syncGame = useCallback(() => {
    if (!isPlaying || !audioContext.current) return;

    const elapsed = audioContext.current.currentTime - startTimeRef.current;
    
    let currentRoundIdx = -1;
    for (let i = 0; i < ROUND_SEQUENCES.length; i++) {
      const seq = ROUND_SEQUENCES[i];
      const roundStart = seq.intro[0];
      const roundEnd = i < ROUND_SEQUENCES.length - 1 ? ROUND_SEQUENCES[i+1].intro[0] : 999;
      
      if (elapsed >= roundStart && elapsed < roundEnd) {
        currentRoundIdx = i;
        break;
      }
    }

    if (currentRoundIdx === -1 || currentRoundIdx >= currentChallenge.rounds.length) {
      if (elapsed > ROUND_SEQUENCES[ROUND_SEQUENCES.length - 1].active[7] + 1) {
        stopGame();
      }
      return;
    }

    const seq = ROUND_SEQUENCES[currentRoundIdx];

    let newIntroCount = 0;
    for (let i = 0; i < seq.intro.length; i++) {
      if (elapsed >= seq.intro[i]) {
        newIntroCount = i + 1;
      }
    }

    if (gameProgress.round !== currentRoundIdx) {
      setGameProgress(prev => ({ ...prev, round: currentRoundIdx, slot: -1 }));
      setIntroVisibleCount(0);
    }

    if (newIntroCount > introVisibleCount) {
      setIntroVisibleCount(newIntroCount);
      playTick(400, 0.05);
    }

    let newSlotIdx = -1;
    let currentPhase: 'INTRO' | 'ACTIVE' = 'INTRO';
    for (let i = 0; i < seq.active.length; i++) {
      if (elapsed >= seq.active[i]) {
        newSlotIdx = i;
        currentPhase = 'ACTIVE';
      }
    }

    setGamePhase(currentPhase);
    
    if (newSlotIdx !== gameProgress.slot) {
      if (newSlotIdx !== -1) {
        playTick(180, 0.12);
      }
      setGameProgress(prev => ({ ...prev, slot: newSlotIdx }));
    }

    animationFrameRef.current = requestAnimationFrame(syncGame);
  }, [isPlaying, introVisibleCount, currentChallenge.rounds.length, gameProgress.round, gameProgress.slot, playTick]);

  useEffect(() => {
    if (isPlaying) {
      animationFrameRef.current = requestAnimationFrame(syncGame);
    } else {
      if (animationFrameRef.current) cancelAnimationFrame(animationFrameRef.current);
    }
    return () => {
      if (animationFrameRef.current) cancelAnimationFrame(animationFrameRef.current);
    };
  }, [isPlaying, syncGame]);

  const stopGame = () => {
    setIsPlaying(false);
    setGamePhase('IDLE');
    if (musicSource.current) {
      try { musicSource.current.stop(); } catch(e) {}
      musicSource.current = null;
    }
    setGameProgress({ round: 0, slot: -1 });
    setIntroVisibleCount(0);
  };

  const handleStartGame = () => {
    initAudio();
    stopGame();
    startTimeRef.current = audioContext.current!.currentTime;
    if (musicBuffer) {
      musicSource.current = audioContext.current!.createBufferSource();
      musicSource.current.buffer = musicBuffer;
      musicSource.current.connect(audioContext.current!.destination);
      musicSource.current.start();
    }
    setIsPlaying(true);
  };

  const handleMusicUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      initAudio();
      setMusicName(file.name);
      const arrayBuffer = await file.arrayBuffer();
      const decodedBuffer = await audioContext.current!.decodeAudioData(arrayBuffer);
      setMusicBuffer(decodedBuffer);
    }
  };

  const handleBgUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = (event) => setBgUrl(event.target?.result as string);
      reader.readAsDataURL(file);
    }
  };

  const generateAIWords = async (roundIdx: number) => {
    setLoadingAI(true);
    try {
      const theme = currentChallenge.rounds[roundIdx].theme;
      const words = await generateWordsForTheme(theme);
      const newChallenge = { ...currentChallenge };
      newChallenge.rounds[roundIdx].slots = newChallenge.rounds[roundIdx].slots.map((slot, idx) => ({
        ...slot,
        word: words[idx] || slot.word,
        imageUrl: slot.imageUrl || `https://picsum.photos/seed/${theme}-${idx}/400`
      }));
      setCurrentChallenge(newChallenge);
    } finally {
      setLoadingAI(false);
    }
  };

  const triggerUpload = (roundIdx: number, slotIdx: number) => {
    uploadTarget.current = { round: roundIdx, slot: slotIdx };
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
      fileInputRef.current.click();
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file && uploadTarget.current) {
      const reader = new FileReader();
      reader.onload = (event) => {
        const dataUrl = event.target?.result as string;
        const { round, slot } = uploadTarget.current!;
        const newChallenge = { ...currentChallenge };
        newChallenge.rounds[round].slots[slot].imageUrl = dataUrl;
        setCurrentChallenge(newChallenge);
      };
      reader.readAsDataURL(file);
    }
  };

  const currentRound = currentChallenge.rounds[gameProgress.round] || currentChallenge.rounds[0];

  return (
    <div className={`min-h-screen max-h-screen flex flex-col items-center select-none overflow-hidden relative bg-[#FFFDF0] text-black`}>
      <style>{`
        @keyframes bounceIn {
          0% { transform: scale(0.1); opacity: 0; }
          60% { transform: scale(1.15); opacity: 1; }
          100% { transform: scale(1); }
        }
        .animate-bounce-in {
          animation: bounceIn 0.25s cubic-bezier(0.175, 0.885, 0.32, 1.275) forwards;
        }
        .beat-ring {
          position: absolute;
          inset: 0;
          border: 4px solid #FACC15;
          opacity: 0;
          pointer-events: none;
          z-index: 0;
        }
        .animate-pulse-ring {
          animation: pulseRing 0.5s infinite ease-out;
        }
        @keyframes pulseRing {
          0% { transform: scale(1); opacity: 0.3; border-width: 4px; }
          100% { transform: scale(1.15); opacity: 0; border-width: 0px; }
        }
        .bg-custom {
          background-image: url('${bgUrl}');
          background-size: cover;
          background-position: center;
        }
        .neo-shadow {
          box-shadow: 4px 4px 0px 0px rgba(0,0,0,1);
        }
      `}</style>

      {/* BACKGROUND LAYER */}
      <div className={`absolute inset-0 transition-opacity duration-1000 ${bgUrl ? 'bg-custom' : 'bg-[#FFFDF0]'}`}></div>
      {bgUrl && <div className="absolute inset-0 bg-white/20 backdrop-blur-[2px]"></div>}

      <div className={`beat-ring ${isPulsing ? 'animate-pulse-ring' : ''}`}></div>
      
      <input type="file" ref={fileInputRef} onChange={handleFileChange} accept="image/*" className="hidden" />
      <input type="file" ref={musicInputRef} onChange={handleMusicUpload} accept="audio/*" className="hidden" />
      <input type="file" ref={bgInputRef} onChange={handleBgUpload} accept="image/*" className="hidden" />

      {state === 'HOME' && (
        <div className="flex-1 flex flex-col items-center justify-center space-y-8 z-10 p-6 text-center">
          <div className="space-y-4 animate-in fade-in slide-in-from-bottom-8 duration-700">
            <div className="bg-black text-yellow-400 inline-block px-4 py-1 font-black uppercase tracking-tighter text-xl transform -rotate-2 mb-2">SAY THE WORD</div>
            <h1 className="text-9xl font-black tracking-tighter text-black uppercase italic leading-[0.8] drop-shadow-[8px_8px_0px_rgba(250,204,21,1)]">
              BEAT<br /><span className="text-indigo-600 drop-shadow-[8px_8px_0px_rgba(0,0,0,1)]">WORDS</span>
            </h1>
            <p className="text-2xl text-gray-800 font-black uppercase tracking-widest mt-6">HÔ VANG TỪ THEO TỪNG NHỊP!</p>
          </div>

          <div className="flex flex-row gap-5 w-full max-w-lg justify-center mt-8">
            <button 
              onClick={() => { setState('PLAY'); stopGame(); }}
              className="bg-white border-4 border-black neo-shadow active:shadow-none active:translate-x-1 active:translate-y-1 py-4 px-8 rounded-none text-2xl font-black flex items-center justify-center gap-3 transition-all uppercase italic text-black group min-w-[180px]"
            >
              <Play size={24} fill="black" className="group-hover:scale-110 transition-transform" /> BẮT ĐẦU
            </button>
            <button 
              onClick={() => setState('CREATE')}
              className="bg-yellow-400 border-4 border-black neo-shadow active:shadow-none active:translate-x-1 active:translate-y-1 py-4 px-8 rounded-none text-2xl font-black flex items-center justify-center gap-3 transition-all text-black uppercase italic min-w-[180px]"
            >
              <Plus size={24} strokeWidth={4} /> CÀI ĐẶT
            </button>
          </div>
          
          <div className="flex items-center gap-2 text-black/40 font-black uppercase tracking-widest text-xs mt-12 bg-white/50 px-3 py-1 border border-black/10">
             <Activity size={14} /> Dựa trên thử thách "Say the Word on Beat"
          </div>
        </div>
      )}

      {state === 'CREATE' && (
        <div className="w-full max-w-5xl h-full flex flex-col p-6 z-10 overflow-y-auto pb-48">
          <div className="flex items-center justify-between mb-10">
            <div className="flex items-center gap-4">
              <button onClick={() => setState('HOME')} className="p-3 bg-white border-4 border-black rounded-none neo-shadow hover:shadow-none transition-all">
                <ChevronLeft size={28} strokeWidth={4} />
              </button>
              <h2 className="text-4xl font-black uppercase italic tracking-tighter">CHỈNH SỬA VÒNG</h2>
            </div>
            <div className="flex gap-2">
              {currentChallenge.rounds.map((_, idx) => (
                <button
                  key={idx}
                  onClick={() => setActiveRoundIdx(idx)}
                  className={`w-12 h-12 rounded-none border-4 border-black font-black text-xl transition-all ${
                    activeRoundIdx === idx ? 'bg-indigo-600 text-white translate-y-1' : 'bg-white neo-shadow'
                  }`}
                >
                  {idx + 1}
                </button>
              ))}
            </div>
          </div>

          <div className="bg-white border-4 border-black rounded-none p-8 neo-shadow space-y-8 mb-10">
            <div className="flex flex-col md:flex-row items-end gap-6">
              <div className="flex-1 w-full">
                <label className="text-xs font-black uppercase text-gray-400 block mb-2 tracking-widest">Chủ đề Vòng {activeRoundIdx + 1}</label>
                <input 
                  type="text"
                  value={currentChallenge.rounds[activeRoundIdx].theme}
                  onChange={(e) => {
                    const newC = {...currentChallenge};
                    newC.rounds[activeRoundIdx].theme = e.target.value;
                    setCurrentChallenge(newC);
                  }}
                  className="text-3xl font-black w-full border-b-4 border-black focus:outline-none pb-2 bg-transparent text-black placeholder-gray-200 rounded-none uppercase"
                />
              </div>
              <button 
                disabled={loadingAI}
                onClick={() => generateAIWords(activeRoundIdx)}
                className={`bg-indigo-400 border-4 border-black px-6 py-4 rounded-none flex items-center gap-3 font-black uppercase neo-shadow hover:shadow-none hover:translate-x-1 hover:translate-y-1 transition-all text-base ${loadingAI ? 'opacity-50' : ''}`}
              >
                {loadingAI ? <RefreshCw className="animate-spin" size={20} /> : <Sparkles size={20} />} TẠO TỪ AI
              </button>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              {currentChallenge.rounds[activeRoundIdx].slots.map((slot, slotIdx) => (
                <div key={slot.id} className="group relative">
                  <div 
                    onClick={() => triggerUpload(activeRoundIdx, slotIdx)}
                    className={`aspect-square border-4 rounded-none overflow-hidden relative transition-all bg-gray-50 flex flex-col items-center justify-center cursor-pointer group/slot ${slot.imageUrl ? 'border-black neo-shadow' : 'border-dashed border-gray-300'}`}
                  >
                    {slot.imageUrl ? (
                      <>
                        <img src={slot.imageUrl} className="w-full h-full object-cover" alt={slot.word} />
                        <div className="absolute inset-0 bg-black/40 opacity-0 group-hover/slot:opacity-100 flex items-center justify-center transition-opacity">
                          <Upload className="text-white" size={32} strokeWidth={3} />
                        </div>
                      </>
                    ) : (
                      <Upload size={32} strokeWidth={4} className="text-gray-300 group-hover/slot:text-black transition-colors" />
                    )}
                  </div>
                  <input
                    type="text"
                    value={slot.word}
                    onChange={(e) => {
                       const newC = {...currentChallenge};
                       newC.rounds[activeRoundIdx].slots[slotIdx].word = e.target.value;
                       setCurrentChallenge(newC);
                    }}
                    placeholder={`Từ ${slot.id}`}
                    className="w-full text-center mt-3 font-black text-xl bg-transparent border-b-2 border-black/10 focus:border-black focus:outline-none uppercase text-black rounded-none"
                  />
                </div>
              ))}
            </div>
          </div>

          <div className="bg-white border-4 border-black rounded-none p-8 neo-shadow space-y-10">
             <div className="flex flex-col md:flex-row items-start justify-between gap-10">
                <div className="flex flex-col gap-6 flex-1 w-full">
                  <h3 className="text-3xl font-black uppercase italic flex items-center gap-3"><MusicIcon size={28} /> ÂM NHẠC & NỀN</h3>
                  <div className="flex flex-wrap items-center gap-4">
                    <button 
                      onClick={() => musicInputRef.current?.click()}
                      className="bg-black text-white px-6 py-3 rounded-none flex items-center gap-3 font-black text-sm uppercase neo-shadow hover:shadow-none active:translate-y-1 transition-all"
                    >
                      <Upload size={20} /> {musicName ? musicName.slice(0, 15) + '...' : "Tải nhạc (MP3)"}
                    </button>
                    <button 
                      onClick={() => bgInputRef.current?.click()}
                      className="bg-white border-4 border-black px-6 py-3 rounded-none flex items-center gap-3 font-black text-sm uppercase neo-shadow hover:shadow-none active:translate-y-1 transition-all"
                    >
                      <ImageIcon size={20} /> Ảnh Nền
                    </button>
                    {bgUrl && (
                      <button onClick={() => setBgUrl('')} className="p-3 bg-red-500 border-4 border-black text-white rounded-none">
                        <X size={20} strokeWidth={4} />
                      </button>
                    )}
                  </div>
                  <div className="flex items-center gap-4">
                    <button 
                      onClick={() => setShowWords(!showWords)}
                      className={`flex items-center gap-3 px-6 py-3 rounded-none border-4 border-black font-black uppercase transition-all neo-shadow hover:shadow-none text-xs ${showWords ? 'bg-green-100' : 'bg-red-100'}`}
                    >
                      {showWords ? <Eye size={20} /> : <EyeOff size={20} />}
                      {showWords ? "Hiện chữ" : "Ẩn chữ"}
                    </button>
                  </div>
                </div>

                <div className="flex flex-col gap-6 w-full md:w-auto">
                  <h3 className="text-3xl font-black uppercase italic flex items-center gap-3"><Timer size={28} /> NHỊP ĐIỆU</h3>
                  <div className="bg-white border-4 border-black p-6 rounded-none flex items-center justify-between gap-10 font-black text-5xl neo-shadow min-w-[240px]">
                    <button onClick={() => setBpm(b => Math.max(b-5, 40))} className="w-14 h-14 bg-gray-50 rounded-none flex items-center justify-center hover:bg-red-200 transition-all border-2 border-black">-</button>
                    <div className="flex flex-col items-center">
                      <span className="tabular-nums tracking-tighter">{bpm}</span>
                      <span className="text-[12px] uppercase text-gray-400 tracking-widest font-black">BPM</span>
                    </div>
                    <button onClick={() => setBpm(b => Math.min(b+5, 240))} className="w-14 h-14 bg-gray-50 rounded-none flex items-center justify-center hover:bg-green-200 transition-all border-2 border-black">+</button>
                  </div>
                </div>
             </div>
          </div>

          <div className="flex justify-between items-center mt-16 mb-12 px-4">
            <button onClick={() => setState('HOME')} className="text-black font-black text-xl uppercase hover:bg-black hover:text-white px-6 py-2 rounded-none transition-all">Quay lại</button>
            <button onClick={() => setState('PLAY')} className="bg-green-400 border-4 border-black px-16 py-5 rounded-none font-black text-3xl uppercase neo-shadow active:shadow-none active:translate-x-1 active:translate-y-1 transition-all hover:bg-green-500">CHƠI NGAY</button>
          </div>
        </div>
      )}

      {state === 'PLAY' && (
        <div className="w-full max-w-7xl h-full flex flex-col p-6 z-10 items-center justify-start relative pt-8">
          <button onClick={() => { setState('HOME'); stopGame(); }} className="absolute top-8 right-8 p-4 bg-white border-4 border-black rounded-none neo-shadow hover:shadow-none transition-all hover:scale-110">
            <Home size={28} strokeWidth={5} />
          </button>

          <div className="flex items-center justify-center mb-12">
            <h2 className="text-5xl font-black tracking-tighter text-black uppercase font-roboto flex items-center gap-4">
              ROUND {gameProgress.round + 1} / {currentChallenge.rounds.length}
            </h2>
          </div>

          <div className="w-full grid grid-cols-2 md:grid-cols-4 gap-4 max-w-6xl mx-auto px-6">
            {currentRound.slots.map((slot, i) => {
              const isVisible = isPlaying && i < introVisibleCount;
              const isActive = isPlaying && gamePhase === 'ACTIVE' && i === gameProgress.slot;
              
              return (
                <div 
                  key={`${gameProgress.round}-${slot.id}`} 
                  className={`relative aspect-square transition-all duration-150 ${
                    isVisible ? 'opacity-100 scale-100' : 'opacity-0 scale-50'
                  } ${
                    isActive ? 'scale-[1.1]' : 'scale-100'
                  } ${
                    isPlaying && gamePhase === 'INTRO' && i === introVisibleCount - 1 ? 'animate-bounce-in' : ''
                  }`}
                >
                  <div className={`w-full h-full bg-white border-4 transition-all duration-75 rounded-none overflow-hidden flex flex-col items-center justify-center shadow-2xl relative ${
                    isActive 
                      ? 'border-[#22c55e] border-[6px] shadow-[0px_0px_40px_rgba(34,197,94,0.6)] z-20' 
                      : 'border-black z-10'
                  }`}>
                    {slot.imageUrl ? (
                      <img src={slot.imageUrl} className="w-full h-full object-cover" alt={slot.word} />
                    ) : (
                      <div className="text-8xl font-black text-black/5">{slot.id}</div>
                    )}
                  </div>
                  
                  {showWords && (
                    <div className={`absolute -bottom-6 left-0 w-full text-center transition-all duration-200 z-30 ${isActive ? 'opacity-100 translate-y-0 scale-110' : 'opacity-0 translate-y-4 scale-90'}`}>
                       <span className="bg-black text-white px-6 py-2 rounded-none font-black text-3xl uppercase italic border-2 border-white neo-shadow inline-block">
                         {slot.word || "???"}
                       </span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {!isPlaying && (
            <div className="fixed inset-0 bg-yellow-400/90 backdrop-blur-md z-[200] flex items-center justify-center p-8">
              <div className="bg-white border-[6px] border-black p-12 rounded-none text-center space-y-10 neo-shadow max-xl w-full">
                <div className="w-24 h-24 bg-indigo-600 border-4 border-black rounded-none flex items-center justify-center mx-auto animate-bounce">
                  <Play size={48} fill="white" className="ml-2" />
                </div>
                <h3 className="text-7xl font-black uppercase italic text-black leading-none tracking-tighter">SẴN SÀNG?</h3>
                <div className="bg-gray-50 border-4 border-black p-6 rounded-none space-y-4">
                  <div className="flex justify-between items-center text-2xl font-black">
                    <span className="text-gray-400 uppercase">NHẠC:</span>
                    <span className="text-indigo-600 font-black italic truncate max-w-[200px]">{musicName || "Mặc định"}</span>
                  </div>
                  <div className="flex justify-between items-center text-2xl font-black">
                    <span className="text-gray-400 uppercase">VÒNG:</span>
                    <span className="text-black">{currentChallenge.rounds.length}</span>
                  </div>
                </div>
                <button 
                  onClick={handleStartGame}
                  className="w-full bg-green-400 border-4 border-black px-10 py-6 rounded-none text-5xl font-black uppercase neo-shadow active:shadow-none active:translate-y-2 transition-all hover:bg-green-500"
                >
                  BẮT ĐẦU!
                </button>
              </div>
            </div>
          )}

          {isPlaying && (
            <div className="mt-24 flex flex-col items-center gap-10">
               <div className="flex items-center gap-12">
                  <div className={`w-14 h-14 rounded-none border-4 border-black transition-all duration-75 ${isPulsing ? 'bg-yellow-400 scale-125 rotate-45' : 'bg-white scale-100 rotate-0'}`} />
                  <div className={`w-14 h-14 rounded-none border-4 border-black transition-all duration-75 ${isPulsing ? 'bg-indigo-600 scale-125 -rotate-45' : 'bg-white scale-100 rotate-0'}`} />
                  <div className={`w-14 h-14 rounded-none border-4 border-black transition-all duration-75 ${isPulsing ? 'bg-green-400 scale-125 rotate-12' : 'bg-white scale-100 rotate-0'}`} />
               </div>
              <button 
                onClick={stopGame}
                className="bg-black text-white px-20 py-8 rounded-none font-black text-3xl uppercase italic hover:bg-red-600 hover:scale-105 transition-all neo-shadow active:shadow-none border-2 border-white/20"
              >
                DỪNG LẠI
              </button>
            </div>
          )}
        </div>
      )}

      {state !== 'PLAY' && (
        <div className="fixed bottom-8 w-full flex justify-center p-4 pointer-events-none z-[300]">
          <div className="bg-white border-4 border-black rounded-none p-4 flex gap-8 pointer-events-auto neo-shadow">
            <button onClick={() => { setState('HOME'); stopGame(); }} className={`p-4 rounded-none transition-all border-4 ${state === 'HOME' ? 'bg-yellow-400 border-black' : 'border-transparent hover:bg-gray-100'}`}>
              <Home size={36} strokeWidth={4} />
            </button>
            <button onClick={() => { setState('PLAY'); stopGame(); }} className={`p-4 rounded-none transition-all border-4 ${(state as string) === 'PLAY' ? 'bg-yellow-400 border-black' : 'border-transparent hover:bg-gray-100'}`}>
              <Play size={36} strokeWidth={4} />
            </button>
            <button onClick={() => { setState('CREATE'); stopGame(); }} className={`p-4 rounded-none transition-all border-4 ${state === 'CREATE' ? 'bg-yellow-400 border-black' : 'border-transparent hover:bg-gray-100'}`}>
              <Plus size={36} strokeWidth={4} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
