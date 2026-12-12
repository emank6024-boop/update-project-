import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Sprout,
  Search,
  RefreshCw,
  AlertCircle,
  AlertTriangle,
  Mic,
  Square,
  Upload,
  Camera,
  X,
  FileImage,
  CheckCircle2,
  Maximize2,
  Droplets,
  Bug,
  CloudSun,
} from 'lucide-react';
import { FormattedMarkdown } from '../FormattedMarkdown';
import { LanguageCode } from '../../types';
import { useLanguage } from '../../context/LanguageContext';
import { AudioControlBar } from '../AudioControlBar';
import { useSpeechRecognition } from '../../utils/useSpeechRecognition';
import { SmartVisualCard } from '../SmartVisualCard';
import { useAuth } from '../../context/AuthContext';
import {
  saveFeatureHistoryItem,
  loadFeatureHistory,
  FeatureHistoryItem,
} from '../../lib/firestoreService';
import { getAuthHeaders } from '../../lib/workspaceService';
import { Telemetry } from '../../lib/telemetry';
import { Bdi } from '../../utils/bidi';

interface FarmerAssistantProps {
  selectedLanguage: LanguageCode;
}

type FarmerTab = 'ask' | 'upload' | 'care' | 'pests' | 'weather';

export const FarmerAssistant: React.FC<FarmerAssistantProps> = ({ selectedLanguage }) => {
  const { user } = useAuth();
  const { isRTL, t, currentLanguage } = useLanguage();
  const [activeTab, setActiveTab] = useState<FarmerTab>('ask');
  const [careMode, setCareMode] = useState<'crop-care' | 'fertilizer'>('crop-care');
  const [weatherSubMode, setWeatherSubMode] = useState<'weather' | 'market' | 'schemes'>('weather');
  const [query, setQuery] = useState('');
  const [crop, setCrop] = useState('wheat');
  const [province, setProvince] = useState('Punjab');
  const [acreage, setAcreage] = useState('1');
  const [stage, setStage] = useState('Tillering / Vegetative');
  const [cityOrMandi, setCityOrMandi] = useState('Multan');
  const [isLoading, setIsLoading] = useState(false);
  const [result, setResult] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);

  const [farmerHistory, setFarmerHistory] = useState<FeatureHistoryItem[]>(() =>
    loadFeatureHistory('farmer', user?.id)
  );

  useEffect(() => {
    try {
      const stored = sessionStorage.getItem('paklingo_active_query_farmer');
      if (stored) {
        const item = JSON.parse(stored) as FeatureHistoryItem;
        if (item.query) setQuery(item.query);
        if (item.crop) setCrop(item.crop);
        if (item.resultText) {
          setResult({
            answer: item.resultText,
            guidance: item.resultText,
            analysis: item.resultText,
            advice: item.resultText,
          });
        }
        sessionStorage.removeItem('paklingo_active_query_farmer');
      }
    } catch {}
  }, []);

  const [uploadedImage, setUploadedImage] = useState<string | null>(null);
  const [uploadedMimeType, setUploadedMimeType] = useState<string>('image/jpeg');
  const [uploadedFileName, setUploadedFileName] = useState<string>('');
  const [isEnlargeOpen, setIsEnlargeOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);

  const crops = [
    { label: t('farmer.wheat', 'Wheat (Gandum)'), value: 'wheat' },
    { label: t('farmer.potato', 'Potato'), value: 'potato' },
    { label: t('farmer.cotton', 'Cotton (Kapas)'), value: 'cotton' },
    { label: t('farmer.rice', 'Rice (Chawal)'), value: 'rice' },
    { label: t('farmer.sugarcane', 'Sugarcane (Kamad)'), value: 'sugarcane' },
    { label: t('farmer.maize', 'Maize (Makai)'), value: 'maize' },
  ];

  const handleImageSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      setError(t('farmer.invalidImage', 'Please select a valid image file (JPG, PNG, WebP).'));
      return;
    }

    if (file.size > 15 * 1024 * 1024) {
      setError(t('farmer.imageTooLarge', 'Image is too large. Please select a photo under 15MB.'));
      return;
    }

    setError(null);
    setUploadedFileName(file.name);
    setUploadedMimeType(file.type || 'image/jpeg');

    const reader = new FileReader();
    reader.onload = (event) => {
      setUploadedImage(event.target?.result as string);
    };
    reader.readAsDataURL(file);
  };

  const handleRemoveImage = () => {
    setUploadedImage(null);
    setUploadedFileName('');
    if (fileInputRef.current) fileInputRef.current.value = '';
    if (cameraInputRef.current) cameraInputRef.current.value = '';
  };

  const extractResponseText = (data: any) =>
    data?.analysis ||
    data?.guidance ||
    data?.advice ||
    data?.answer ||
    data?.careGuide ||
    data?.pestInfo ||
    data?.plan ||
    data?.schemesInfo ||
    data?.marketGuidance ||
    data?.text ||
    '';

  const recordFarmerResult = useCallback(
    (titlePrefix: string, queryText: string, ans: string) => {
      if (!ans) return;
      const saved = saveFeatureHistoryItem(
        'farmer',
        {
          title: `${titlePrefix}: ${queryText.slice(0, 50)}`,
          query: queryText,
          subtitle: ans.slice(0, 100),
          resultText: ans,
          crop,
          language: selectedLanguage,
        },
        user?.id
      );
      setFarmerHistory((prev) => [saved, ...prev.filter((x) => x.id !== saved.id)].slice(0, 20));
      Telemetry.trackEvent('farmer_query', {
        feature: 'farmer-assistant',
        language: selectedLanguage,
        summary: `${titlePrefix}: ${queryText.slice(0, 70)}`,
      });
    },
    [crop, selectedLanguage, user?.id]
  );

  const handleAsk = useCallback(
    async (textToSend?: string) => {
      const q = (textToSend !== undefined ? textToSend : query).trim();
      if (isLoading) return;

      let endpoint = '/api/farmer/ask';
      let body: Record<string, any> = { language: selectedLanguage };
      let titleLabel = crop.toUpperCase();

      if (activeTab === 'ask') {
        if (!q) return;
        endpoint = '/api/farmer/ask';
        body = { query: q, question: q, crop, cropType: crop, province, language: selectedLanguage };
      } else if (activeTab === 'care') {
        if (careMode === 'fertilizer') {
          endpoint = '/api/farmer/fertilizer';
          body = { crop, acreage: Number(acreage) || 1, budget: q || 'Balanced standard', language: selectedLanguage };
          titleLabel = `${crop.toUpperCase()} Fertilizer`;
        } else {
          endpoint = '/api/farmer/crop-care';
          body = { crop, stage: q || stage, province, language: selectedLanguage };
          titleLabel = `${crop.toUpperCase()} Care`;
        }
      } else if (activeTab === 'pests') {
        if (!q) {
          setError(t('farmer.pestRequiredError', 'Please enter a pest or insect name (e.g., Whitefly, Pink Bollworm, Armyworm).'));
          return;
        }
        endpoint = '/api/farmer/pest-info';
        body = { pestName: q, crop, language: selectedLanguage };
        titleLabel = `${crop.toUpperCase()} Pest`;
      } else if (activeTab === 'weather') {
        if (weatherSubMode === 'weather') {
          endpoint = '/api/farmer/weather-guidance';
          body = { city: cityOrMandi || 'Multan', crop, forecastNotes: q || 'Seasonal field operations check', language: selectedLanguage };
          titleLabel = `${cityOrMandi} Weather`;
        } else if (weatherSubMode === 'market') {
          endpoint = '/api/farmer/market-info';
          body = { crop, mandi: cityOrMandi, province, language: selectedLanguage };
          titleLabel = `${crop.toUpperCase()} Mandi`;
        } else {
          endpoint = '/api/farmer/schemes';
          body = { province, query: q || 'Kisan Card, solar tubewell, and seed subsidies overview', language: selectedLanguage };
          titleLabel = `${province} Schemes`;
        }
      }

      setIsLoading(true);
      setError(null);
      try {
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: getAuthHeaders(),
          body: JSON.stringify(body),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.message || data.error || t('common.error', 'Failed to consult farmer advisory.'));
        setResult(data);
        const ans = extractResponseText(data);
        recordFarmerResult(titleLabel, q || `${crop} ${activeTab}`, ans);
      } catch (err: any) {
        setError(err.message || t('common.error', 'Error consulting agricultural engine.'));
      } finally {
        setIsLoading(false);
      }
    },
    [acreage, activeTab, careMode, cityOrMandi, crop, isLoading, province, query, recordFarmerResult, selectedLanguage, stage, t, weatherSubMode]
  );

  const handleAnalyzePhoto = useCallback(async () => {
    if (!uploadedImage && !query.trim()) {
      setError(t('farmer.needPhotoOrText', 'Please upload a photo of your crop or describe the symptoms.'));
      return;
    }

    setIsLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/farmer/disease-analysis', {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({
          imageBase64: uploadedImage || undefined,
          mimeType: uploadedMimeType,
          crop,
          symptoms: query.trim() || undefined,
          plantPart: 'Leaves / Stem / Fruit',
          language: selectedLanguage,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || data.error || t('farmer.analysisFailed', 'Could not complete crop disease analysis.'));
      setResult(data);
      const ans = extractResponseText(data);
      recordFarmerResult(`${crop.toUpperCase()} Scan`, query.trim() || `${crop} photo disease diagnosis`, ans);
    } catch (err: any) {
      setError(err.message || t('common.error', 'Failed to inspect crop health.'));
    } finally {
      setIsLoading(false);
    }
  }, [crop, query, recordFarmerResult, selectedLanguage, t, uploadedImage, uploadedMimeType]);

  const {
    isListening,
    isTranscribing,
    error: sttError,
    toggleListening,
  } = useSpeechRecognition({
    language: selectedLanguage,
    onTranscript: (spokenText) => {
      setQuery(spokenText);
      if (activeTab === 'ask' || activeTab === 'pests') {
        handleAsk(spokenText);
      }
    },
  });

  const tabs: Array<{ id: FarmerTab; label: string; icon: React.ComponentType<any> }> = [
    { id: 'ask', label: t('farmer.tabAsk', 'Agri Q&A'), icon: Search },
    { id: 'upload', label: t('farmer.tabUpload', 'Crop Photo Scanner'), icon: Camera },
    { id: 'care', label: t('farmer.tabCare', 'Crop Care & Fertilizer'), icon: Droplets },
    { id: 'pests', label: t('farmer.tabPests', 'Pest Guide'), icon: Bug },
    { id: 'weather', label: t('farmer.tabWeather', 'Weather, Mandi & Schemes'), icon: CloudSun },
  ];

  const responseText = extractResponseText(result);

  return (
    <div className="w-full space-y-6 py-4" dir={isRTL ? 'rtl' : 'ltr'}>
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 flex items-center justify-center border border-emerald-500/20">
            <Sprout className="w-6 h-6" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-xl font-bold text-[var(--text-primary)]">
                {t('farmer.title', 'Kissan Agriculture Advisory AI')}
              </h1>
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 font-bold">
                {currentLanguage.nativeName}
              </span>
            </div>
            <p className="text-xs text-[var(--text-secondary)]">
              {t(
                'farmer.subtitle',
                'Crop diseases, pest management, fertilizer schedules, mandi market trends, and seasonal advisories'
              )}
            </p>
          </div>
        </div>
        {farmerHistory.length > 0 && (
          <span className="text-[11px] text-[var(--text-secondary)] font-medium">
            {t('farmer.savedAdvisories', '{count} saved advisories', { count: farmerHistory.length })}
          </span>
        )}
      </div>

      {/* Mode Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border)] pb-3">
        {tabs.map((tabItem) => {
          const IconComp = tabItem.icon;
          const active = activeTab === tabItem.id;
          return (
            <button
              key={tabItem.id}
              type="button"
              onClick={() => {
                setActiveTab(tabItem.id);
                setError(null);
              }}
              className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                active
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'bg-[var(--surface)] text-[var(--text-primary)] hover:bg-[var(--surface-secondary)] border border-[var(--border)]'
              }`}
            >
              <IconComp className="w-3.5 h-3.5" />
              <span>{tabItem.label}</span>
            </button>
          );
        })}
      </div>

      {/* Crop & Province Selector Filter */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-[var(--text-secondary)]">
            {t('farmer.cropsTitle', 'Major Pakistani Crops Supported')}:
          </span>
          {crops.map((c) => (
            <button
              key={c.value}
              type="button"
              onClick={() => setCrop(c.value)}
              className={`px-3 py-1.5 rounded-xl border text-xs font-semibold transition-all cursor-pointer ${
                crop === c.value
                  ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                  : 'bg-[var(--surface)] hover:bg-[var(--surface-secondary)] border-[var(--border)] text-[var(--text-primary)]'
              }`}
            >
              {c.label}
            </button>
          ))}
        </div>

        <select
          value={province}
          onChange={(e) => setProvince(e.target.value)}
          aria-label={t('farmer.selectProvinceAria', 'Select Province')}
          className="px-3 py-1.5 rounded-xl bg-[var(--surface)] border border-[var(--border)] text-xs font-semibold text-[var(--text-primary)]"
        >
          <option value="Punjab">{t('farmer.provPunjab', 'Punjab')}</option>
          <option value="Sindh">{t('farmer.provSindh', 'Sindh')}</option>
          <option value="Khyber Pakhtunkhwa">{t('farmer.provKP', 'Khyber Pakhtunkhwa')}</option>
          <option value="Balochistan">{t('farmer.provBalochistan', 'Balochistan')}</option>
        </select>
      </div>

      {/* Sub-Panels for Non-Upload Modes */}
      {activeTab !== 'upload' && (
        <div className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-xs space-y-3">
          {activeTab === 'care' && (
            <div className="flex flex-wrap items-center gap-2 pb-2 border-b border-[var(--border)]">
              <button
                type="button"
                onClick={() => setCareMode('crop-care')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer border ${
                  careMode === 'crop-care'
                    ? 'bg-emerald-600 text-white border-emerald-600'
                    : 'bg-[var(--surface-secondary)] text-[var(--text-primary)] border-[var(--border)]'
                }`}
              >
                {t('farmer.careGuideBtn', 'Growth Stage Care Guide')}
              </button>
              <button
                type="button"
                onClick={() => setCareMode('fertilizer')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer border ${
                  careMode === 'fertilizer'
                    ? 'bg-emerald-600 text-white border-emerald-600'
                    : 'bg-[var(--surface-secondary)] text-[var(--text-primary)] border-[var(--border)]'
                }`}
              >
                {t('farmer.fertilizerCalcBtn', 'Fertilizer Bag Calculator')}
              </button>

              {careMode === 'fertilizer' ? (
                <label className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)] font-semibold ms-auto">
                  <span>{t('farmer.areaAcresLabel', 'Area (Acres):')}</span>
                  <input
                    type="number"
                    dir="ltr"
                    min="1"
                    max="500"
                    value={acreage}
                    onChange={(e) => setAcreage(e.target.value)}
                    className="w-20 px-2.5 py-1 rounded-lg bg-[var(--surface-secondary)] border border-[var(--border)] text-xs text-[var(--text-primary)]"
                  />
                </label>
              ) : (
                <select
                  value={stage}
                  onChange={(e) => setStage(e.target.value)}
                  className="px-3 py-1.5 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-xs font-semibold text-[var(--text-primary)] ms-auto"
                >
                  <option value="Sowing & Germination">{t('farmer.stageSowing', 'Sowing & Germination')}</option>
                  <option value="Tillering / Vegetative">{t('farmer.stageTillering', 'Tillering / Vegetative')}</option>
                  <option value="Flowering / Booting">{t('farmer.stageFlowering', 'Flowering / Booting')}</option>
                  <option value="Grain Filling & Maturity">{t('farmer.stageGrain', 'Grain Filling & Maturity')}</option>
                </select>
              )}
            </div>
          )}

          {activeTab === 'weather' && (
            <div className="space-y-3 pb-2 border-b border-[var(--border)]">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setWeatherSubMode('weather')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer border ${
                    weatherSubMode === 'weather'
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-[var(--surface-secondary)] text-[var(--text-primary)] border-[var(--border)]'
                  }`}
                >
                  {t('farmer.weatherOpsBtn', 'Weather-Aware Operations')}
                </button>
                <button
                  type="button"
                  onClick={() => setWeatherSubMode('market')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer border ${
                    weatherSubMode === 'market'
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-[var(--surface-secondary)] text-[var(--text-primary)] border-[var(--border)]'
                  }`}
                >
                  {t('farmer.mandiStrategyBtn', 'Mandi Selling Strategy')}
                </button>
                <button
                  type="button"
                  onClick={() => setWeatherSubMode('schemes')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer border ${
                    weatherSubMode === 'schemes'
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-[var(--surface-secondary)] text-[var(--text-primary)] border-[var(--border)]'
                  }`}
                >
                  {t('farmer.kisanSchemesBtn', 'Kisan Card & Gov Schemes')}
                </button>

                {weatherSubMode !== 'schemes' && (
                  <input
                    type="text"
                    dir="auto"
                    value={cityOrMandi}
                    onChange={(e) => setCityOrMandi(e.target.value)}
                    placeholder={t('farmer.districtPlaceholder', 'District / Mandi (e.g., Multan, Sahiwal)')}
                    className="ms-auto px-3 py-1.5 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]"
                  />
                )}
              </div>

              <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/25 text-[11px] text-amber-900 dark:text-amber-200 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  {t(
                    'farmer.weatherNotice',
                    'Live daily mandi auction rates, real-time district rainfall/wind forecasts, and official subsidy deadlines require checking official PMD, Market Committee boards, or provincial Agriculture portals directly.'
                  )}
                </span>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              dir="auto"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleAsk()}
              placeholder={
                activeTab === 'pests'
                  ? t('farmer.pestPlaceholder', 'Enter pest name (e.g., Whitefly, Pink Bollworm, Aphids)...')
                  : activeTab === 'care'
                  ? careMode === 'fertilizer'
                    ? t('farmer.fertilizerNotesPlaceholder', 'Optional notes (e.g., soil salinity, budget focus, previous crop rice)...')
                    : t('farmer.careStagePlaceholder', 'Optional stage question (e.g., irrigation interval during frost)...')
                  : activeTab === 'weather'
                  ? t('farmer.weatherNotesPlaceholder', 'Optional conditions or question (e.g., cloudy humidity before spray, Kisan Card eligibility)...')
                  : t(
                      'farmer.searchPlaceholder',
                      'Ask about wheat yellow rust, cotton pest remedies, urea/DAP timing, or seasonal planting...'
                    )
              }
              className="flex-1 min-w-[200px] px-4 py-2.5 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:outline-hidden"
            />
            <button
              type="button"
              onClick={toggleListening}
              disabled={isTranscribing}
              className={`px-3.5 py-2.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer border ${
                isListening
                  ? 'bg-rose-600 text-white border-rose-600 animate-pulse'
                  : 'bg-[var(--surface-secondary)] hover:bg-[var(--accent-subtle)] text-[var(--text-primary)] border-[var(--border)]'
              }`}
              title={t('assistant.listenControl', 'Voice Input')}
            >
              {isListening ? (
                <>
                  <Square className="w-3.5 h-3.5 fill-current" />
                  <span>{t('voice.stopBtn', 'Stop')}</span>
                </>
              ) : isTranscribing ? (
                <>
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  <span>{t('assistant.transcribing', 'Transcribing speech...')}</span>
                </>
              ) : (
                <>
                  <Mic className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                  <span>{t('assistant.mic', 'Mic')}</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => handleAsk()}
              disabled={isLoading || ((activeTab === 'ask' || activeTab === 'pests') && !query.trim())}
              className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-xs font-semibold flex items-center gap-1.5 transition-all shadow-xs cursor-pointer"
            >
              {isLoading ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
              <span>{t('farmer.inquireBtn', 'Get Agricultural Advice')}</span>
            </button>
          </div>
        </div>
      )}

      {/* Mode 2: Farmer Image Upload Feature */}
      {activeTab === 'upload' && (
        <div className="p-5 rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-xs space-y-4">
          <div>
            <h2 className="text-sm font-bold text-[var(--text-primary)] flex items-center gap-2">
              <Camera className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
              <span>{t('farmer.uploadHeading', 'Upload Crop, Leaf, or Pest Photo')}</span>
            </h2>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">
              {t(
                'farmer.uploadDesc',
                'Upload or capture a clear photo of diseased leaves or pests for visual assessment and management advice'
              )}
            </p>
          </div>

          <input ref={fileInputRef} type="file" accept="image/*" onChange={handleImageSelect} className="hidden" />
          <input ref={cameraInputRef} type="file" accept="image/*" capture="environment" onChange={handleImageSelect} className="hidden" />

          {!uploadedImage ? (
            <div
              onClick={() => fileInputRef.current?.click()}
              className="border-2 border-dashed border-[var(--border)] hover:border-emerald-500/50 rounded-2xl p-6 sm:p-8 flex flex-col items-center justify-center gap-3 text-center cursor-pointer transition-colors bg-[var(--surface-secondary)]/50 group"
            >
              <div className="w-12 h-12 rounded-2xl bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 flex items-center justify-center border border-emerald-500/20 group-hover:scale-105 transition-transform">
                <Upload className="w-6 h-6" />
              </div>
              <div>
                <p className="text-xs font-bold text-[var(--text-primary)]">
                  {t('farmer.clickUpload', 'Click to upload crop or plant photo')}
                </p>
                <p className="text-[10px] text-[var(--text-secondary)] mt-1">
                  <Bdi dir="ltr">PNG, JPG, JPEG, WebP</Bdi> ({t('farmer.maxSizeHint', 'Max 15MB')})
                </p>
              </div>
              <div className="flex items-center gap-2 mt-1">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    cameraInputRef.current?.click();
                  }}
                  className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Camera className="w-3.5 h-3.5" />
                  <span>{t('farmer.takePhoto', 'Take Photo (Camera)')}</span>
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    fileInputRef.current?.click();
                  }}
                  className="px-3 py-1.5 rounded-xl bg-[var(--surface)] hover:bg-[var(--surface-secondary)] text-[var(--text-primary)] border border-[var(--border)] text-[11px] font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <FileImage className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                  <span>{t('farmer.chooseFile', 'Choose File')}</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="p-3 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] flex flex-wrap sm:flex-nowrap items-center gap-4">
              <div
                className="relative w-24 h-24 sm:w-28 sm:h-28 rounded-lg overflow-hidden bg-black/5 shrink-0 border border-[var(--border)] cursor-pointer group"
                onClick={() => setIsEnlargeOpen(true)}
                title={t('farmer.clickEnlarge', 'Click to enlarge')}
              >
                <img src={uploadedImage} alt={t('farmer.uploadedPhotoTitle', 'Uploaded Crop Photo')} className="w-full h-full object-cover group-hover:scale-105 transition-transform" />
                <div className="absolute inset-0 bg-black/30 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity text-white">
                  <Maximize2 className="w-4 h-4" />
                </div>
              </div>
              <div className="flex-1 min-w-[200px] space-y-1">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
                  <Bdi dir="ltr" className="text-xs font-bold text-[var(--text-primary)] truncate max-w-[200px]">
                    {uploadedFileName || 'crop-photo.jpg'}
                  </Bdi>
                </div>
                <p className="text-[11px] text-[var(--text-secondary)]">
                  {t('farmer.selectedCrop', 'Selected Crop:')} {crops.find((c) => c.value === crop)?.label || crop}
                </p>
              </div>
              <button
                type="button"
                onClick={handleRemoveImage}
                className="px-2.5 py-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-700 dark:text-rose-400 text-[11px] font-semibold flex items-center gap-1 cursor-pointer border border-rose-500/20"
              >
                <X className="w-3.5 h-3.5" />
                <span>{t('farmer.removePhoto', 'Remove')}</span>
              </button>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              dir="auto"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleAnalyzePhoto()}
              placeholder={t('farmer.uploadSymptomPlaceholder', 'e.g., Yellow stripe rust spots on lower leaves...')}
              className="flex-1 min-w-[200px] px-4 py-2.5 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:outline-hidden"
            />
            <button
              type="button"
              onClick={handleAnalyzePhoto}
              disabled={(!uploadedImage && !query.trim()) || isLoading}
              className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-xs font-bold flex items-center gap-1.5 transition-all shadow-xs cursor-pointer"
            >
              {isLoading ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
              <span>{t('farmer.analyzeCropBtn', 'Analyze Crop Health')}</span>
            </button>
          </div>
        </div>
      )}

      {(error || sttError) && (
        <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-700 dark:text-rose-400 text-xs font-medium flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span dir="auto">{error || sttError}</span>
        </div>
      )}

      {/* Result Card */}
      {result && responseText && (
        <div className="flex flex-col lg:flex-row gap-6 items-start">
          <div className="flex-1 min-w-0 p-6 rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-xs space-y-4">
            <AudioControlBar
              text={responseText}
              language={selectedLanguage}
              label={`${currentLanguage.nativeName} — ${t('voice.listenBtn', 'Listen Audio')}`}
            />
            <FormattedMarkdown content={responseText} isRTL={isRTL} />
          </div>

          <div className="w-full lg:w-72 xl:w-80 shrink-0 lg:sticky lg:top-4 order-first lg:order-last space-y-3">
            {uploadedImage && (
              <div className="p-3 rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-xs">
                <p className="text-[11px] font-bold text-[var(--text-primary)] mb-2 flex items-center justify-between">
                  <span>{t('farmer.uploadedPhotoTitle', 'Uploaded Crop Photo')}</span>
                  <button
                    type="button"
                    onClick={() => setIsEnlargeOpen(true)}
                    className="text-[10px] text-emerald-700 dark:text-emerald-400 hover:underline flex items-center gap-1 cursor-pointer"
                  >
                    <Maximize2 className="w-2.5 h-2.5" />
                    <span>{t('farmer.enlargeBtn', 'Enlarge')}</span>
                  </button>
                </p>
                <div
                  className="w-full h-36 rounded-xl overflow-hidden bg-black/5 border border-[var(--border)] cursor-pointer"
                  onClick={() => setIsEnlargeOpen(true)}
                >
                  <img src={uploadedImage} alt={t('farmer.uploadedPhotoTitle', 'Uploaded Crop Photo')} className="w-full h-full object-cover" />
                </div>
              </div>
            )}

            <SmartVisualCard
              key={`${crop}_${activeTab}_${query}_${selectedLanguage}`}
              title={`${crop.toUpperCase()} — ${query || activeTab}`}
              prompt={`Agricultural guide for ${crop} crop in Pakistan: ${query || activeTab}`}
              category="farmer"
              language={selectedLanguage}
              initialAspectRatio="4:3"
              autoGenerate={true}
              compact={true}
            />
          </div>
        </div>
      )}

      {/* Lightbox Modal for Uploaded Image */}
      {isEnlargeOpen && uploadedImage && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setIsEnlargeOpen(false)}
        >
          <div
            className="relative max-w-2xl w-full bg-[var(--surface)] rounded-2xl overflow-hidden border border-[var(--border)] p-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-[var(--border)] mb-3">
              <Bdi dir="ltr" className="text-xs font-bold text-[var(--text-primary)]">
                {uploadedFileName || t('farmer.uploadedPhotoTitle', 'Uploaded Crop Photo')}
              </Bdi>
              <button
                type="button"
                onClick={() => setIsEnlargeOpen(false)}
                aria-label={t('common.close', 'Close')}
                className="p-1 rounded-lg hover:bg-[var(--surface-secondary)] text-[var(--text-primary)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="max-h-[70vh] flex items-center justify-center overflow-auto rounded-xl bg-black/5">
              <img src={uploadedImage} alt={t('farmer.uploadedPhotoTitle', 'Uploaded Crop Photo')} className="max-h-[68vh] w-auto object-contain" />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
