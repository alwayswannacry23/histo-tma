import React, { useEffect, useRef, useState } from 'react';
import { TransformWrapper, TransformComponent, ReactZoomPanPinchRef } from 'react-zoom-pan-pinch';
import {
  X,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  CheckCircle2,
  Microscope,
  AlertCircle,
  Cpu,
} from 'lucide-react';
import { ElectronogramItem } from '../data/examContent';
import { getReadableAccent, hexWithAlpha } from '../utils/colorContrast';

interface ElectronogramViewerModalProps {
  em: ElectronogramItem;
  deck: ElectronogramItem[];
  initialBlindMode?: boolean;
  masteredEmIds: string[];
  onToggleMastered: (id: string) => void;
  onSelectEm: (em: ElectronogramItem) => void;
  onOpenRelatedSlide?: (slideId: string) => void;
  onClose: () => void;
  isDark: boolean;
  accentHex: string;
  textOnAccent: string;
  topInsetPx: number;
}

export const ElectronogramViewerModal: React.FC<ElectronogramViewerModalProps> = ({
  em,
  deck,
  initialBlindMode = false,
  masteredEmIds,
  onToggleMastered,
  onSelectEm,
  onOpenRelatedSlide,
  onClose,
  isDark,
  accentHex,
  textOnAccent,
  topInsetPx,
}) => {
  const transformRef = useRef<ReactZoomPanPinchRef | null>(null);
  const [blindMode, setBlindMode] = useState<boolean>(initialBlindMode);
  const [isRevealed, setIsRevealed] = useState<boolean>(!initialBlindMode);
  const [quizCallouts, setQuizCallouts] = useState<boolean>(false);
  const [revealedCallouts, setRevealedCallouts] = useState<Record<number, boolean>>({});
  const [imgBroken, setImgBroken] = useState<boolean>(false);

  const safeDeck = deck.length > 0 ? deck : [em];
  const currentIdx = Math.max(0, safeDeck.findIndex((item) => item.id === em.id));
  const hasPrev = safeDeck.length > 1 && currentIdx > 0;
  const hasNext = safeDeck.length > 1 && currentIdx < safeDeck.length - 1;
  const isMastered = masteredEmIds.includes(em.id);

  const readableAccent = getReadableAccent(accentHex, isDark);
  const accentSoftBg = hexWithAlpha(readableAccent, isDark ? 0.16 : 0.11);

  useEffect(() => {
    setImgBroken(false);
    setRevealedCallouts({});
    setIsRevealed(!blindMode);
    transformRef.current?.resetTransform?.(0);
  }, [em.id, blindMode]);

  const goPrev = () => {
    if (!hasPrev) return;
    onSelectEm(safeDeck[currentIdx - 1]);
  };

  const goNext = () => {
    if (!hasNext) return;
    onSelectEm(safeDeck[currentIdx + 1]);
  };

  const toggleBlindMode = () => {
    setBlindMode((prev) => {
      const next = !prev;
      setIsRevealed(!next);
      return next;
    });
  };

  const handleKnowAndNext = () => {
    if (!isMastered) {
      onToggleMastered(em.id);
    }
    if (hasNext) {
      onSelectEm(safeDeck[currentIdx + 1]);
    } else {
      onClose();
    }
  };

  const pageBg = isDark ? 'bg-[#09090B] text-[#F4F4F5]' : 'bg-[#F4F4F6] text-[#18181B]';
  const cardBg = isDark
    ? 'bg-[#131316] border border-white/[0.08]'
    : 'bg-white border border-black/[0.07]';
  const subCardBg = isDark
    ? 'bg-white/[0.04] border border-white/[0.08] text-zinc-200'
    : 'bg-[#ECEEF2] border border-black/[0.06] text-zinc-800';
  const mutedText = isDark ? 'text-zinc-400' : 'text-zinc-600';
  const subtleText = isDark ? 'text-zinc-500' : 'text-zinc-500';
  const borderCls = isDark ? 'border-white/[0.08]' : 'border-black/[0.07]';

  const hasImage = Boolean(em.imageUrl) && !imgBroken;
  const codeBadge = em.d4Number
    ? `Д4 №${Number.isInteger(em.d4Number) ? em.d4Number : String(em.d4Number).replace('.5', 'б')}`
    : `ЭМ №${em.number}`;

  return (
    <div
      data-testid="em-viewer-modal"
      className={`fixed inset-0 z-50 flex flex-col overflow-hidden select-none ${pageBg}`}
    >
      {/* Шапка */}
      <div
        style={{ paddingTop: `${Math.max(topInsetPx, 8)}px` }}
        className={`shrink-0 px-3 pb-2 border-b ${borderCls}`}
      >
        <div className="max-w-md mx-auto flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть электроннограмму"
            className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 transition-transform active:scale-95 ${cardBg}`}
          >
            <X className="w-5 h-5" strokeWidth={1.5} />
          </button>

          <div
            className={`px-3 h-11 rounded-xl flex items-center justify-center font-mono text-[13px] font-medium tabular-nums shrink-0 ${cardBg}`}
          >
            {currentIdx + 1} / {safeDeck.length}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleBlindMode}
              style={
                blindMode
                  ? { backgroundColor: accentSoftBg, color: readableAccent, borderColor: readableAccent }
                  : undefined
              }
              className={`h-11 px-3 rounded-xl border text-[13px] font-medium flex items-center gap-1.5 transition-transform active:scale-95 ${
                blindMode ? '' : cardBg
              }`}
            >
              {blindMode ? (
                <EyeOff className="w-4 h-4 shrink-0" strokeWidth={1.5} />
              ) : (
                <Eye className="w-4 h-4 shrink-0" strokeWidth={1.5} />
              )}
              <span>{blindMode ? 'Слепой' : 'Разбор'}</span>
            </button>

            <button
              type="button"
              onClick={() => onToggleMastered(em.id)}
              aria-label={isMastered ? 'Снять отметку изучено' : 'Отметить как изучено'}
              style={
                isMastered
                  ? { backgroundColor: hexWithAlpha('#10B981', isDark ? 0.18 : 0.12), borderColor: '#10B981', color: isDark ? '#6EE7B7' : '#047857' }
                  : undefined
              }
              className={`w-11 h-11 rounded-xl border flex items-center justify-center shrink-0 transition-transform active:scale-95 ${
                isMastered ? '' : cardBg
              }`}
            >
              <CheckCircle2 className="w-5 h-5" strokeWidth={1.5} />
            </button>
          </div>
        </div>
      </div>

      {/* Основная прокручиваемая область */}
      <div className="flex-1 overflow-y-auto px-3 pt-3 pb-8">
        <div className="max-w-md mx-auto space-y-3">
          {/* Окно схемы с пинч/колесо зумом */}
          <div className={`rounded-2xl overflow-hidden border ${borderCls} bg-[#FAF9F5] relative`}>
            {hasImage ? (
              <TransformWrapper
                ref={transformRef}
                initialScale={1}
                minScale={1}
                maxScale={5}
                centerOnInit
                wheel={{ step: 0.25 }}
                doubleClick={{ step: 1.5 }}
              >
                {({ zoomIn, zoomOut, resetTransform }) => (
                  <>
                    <TransformComponent
                      wrapperStyle={{ width: '100%', height: '42vh', minHeight: '260px', maxHeight: '420px' }}
                      contentStyle={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                    >
                      <img
                        src={em.imageUrl}
                        alt={blindMode && !isRevealed ? 'Слепая электроннограмма' : em.title}
                        onError={() => setImgBroken(true)}
                        className="w-full h-full object-contain p-2 select-none"
                        draggable={false}
                      />
                    </TransformComponent>

                    <div className="absolute bottom-2 right-2 flex items-center gap-1 bg-black/75 backdrop-blur-md rounded-xl p-1">
                      <button
                        type="button"
                        onClick={() => zoomOut(0.4)}
                        aria-label="Уменьшить"
                        className="w-9 h-9 rounded-lg text-white flex items-center justify-center active:scale-95 transition-transform"
                      >
                        <ZoomOut className="w-4 h-4" strokeWidth={1.75} />
                      </button>
                      <button
                        type="button"
                        onClick={() => resetTransform()}
                        aria-label="Сбросить масштаб"
                        className="w-9 h-9 rounded-lg text-white flex items-center justify-center active:scale-95 transition-transform"
                      >
                        <RotateCcw className="w-4 h-4" strokeWidth={1.75} />
                      </button>
                      <button
                        type="button"
                        onClick={() => zoomIn(0.4)}
                        aria-label="Увеличить"
                        className="w-9 h-9 rounded-lg text-white flex items-center justify-center active:scale-95 transition-transform"
                      >
                        <ZoomIn className="w-4 h-4" strokeWidth={1.75} />
                      </button>
                    </div>
                  </>
                )}
              </TransformWrapper>
            ) : (
              <div
                className={`h-52 flex flex-col items-center justify-center gap-2 px-6 text-center ${
                  isDark ? 'bg-[#131316] text-zinc-400' : 'bg-zinc-100 text-zinc-600'
                }`}
              >
                <Cpu className="w-7 h-7 opacity-60" strokeWidth={1.5} />
                <span className="text-[13px] font-medium">
                  Схема без карточки кафедры
                </span>
                <span className="text-[12px] opacity-80">
                  Ориентируйтесь на ультраструктурные маркеры и описание ниже
                </span>
              </div>
            )}
          </div>

          {/* Навигация по колоде Пред / След */}
          {safeDeck.length > 1 && (
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={goPrev}
                disabled={!hasPrev}
                className={`h-11 rounded-xl flex items-center justify-center gap-1.5 text-[13px] font-medium transition-transform active:scale-[0.98] disabled:opacity-40 ${cardBg}`}
              >
                <ChevronLeft className="w-4 h-4" strokeWidth={1.75} />
                <span>Пред</span>
              </button>
              <button
                type="button"
                onClick={goNext}
                disabled={!hasNext}
                className={`h-11 rounded-xl flex items-center justify-center gap-1.5 text-[13px] font-medium transition-transform active:scale-[0.98] disabled:opacity-40 ${cardBg}`}
              >
                <span>След</span>
                <ChevronRight className="w-4 h-4" strokeWidth={1.75} />
              </button>
            </div>
          )}

          {/* Тело: слепой вопрос или полный разбор */}
          {blindMode && !isRevealed ? (
            <div className={`rounded-2xl p-4 space-y-3 text-center ${cardBg}`}>
              <p className="text-[14px] font-medium leading-snug">
                Определите клетку или структуру и расшифруйте цифры на схеме
              </p>
              <p className={`text-[12px] ${mutedText}`}>
                Приближайте карточку щипком или кнопками «+ / −», чтобы рассмотреть мелкие номера
              </p>
              <button
                type="button"
                onClick={() => setIsRevealed(true)}
                style={{ backgroundColor: accentHex, color: textOnAccent }}
                className="w-full h-11 rounded-xl text-[14px] font-medium transition-transform active:scale-[0.98]"
              >
                Показать ответ и расшифровку
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {/* Заголовок карточки */}
              <div className={`rounded-2xl p-4 space-y-2 ${cardBg}`}>
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className="text-[12px] font-mono tabular-nums px-2 py-0.5 rounded-md font-medium"
                    style={{ backgroundColor: accentSoftBg, color: readableAccent }}
                  >
                    {codeBadge}
                  </span>
                  {em.d4Number && (
                    <span className={`text-[12px] font-mono tabular-nums ${subtleText}`}>
                      ЭМ №{em.number}
                    </span>
                  )}
                  <span className={`text-[12px] ${subtleText}`}>{em.topic}</span>
                </div>
                <h2 className="text-[16px] font-semibold leading-snug">{em.title}</h2>
              </div>

              {/* Как узнать за 3 секунды */}
              {em.keyFeature && (
                <div className={`relative overflow-hidden rounded-2xl p-4 pl-5 space-y-1 ${cardBg}`}>
                  <span
                    aria-hidden="true"
                    className="absolute inset-y-0 left-0 w-[3px]"
                    style={{ backgroundColor: readableAccent }}
                  />
                  <div className="text-[12px] font-semibold" style={{ color: readableAccent }}>
                    Как узнать за 3 секунды
                  </div>
                  <p className={`text-[13px] leading-relaxed ${mutedText}`}>{em.keyFeature}</p>
                </div>
              )}

              {/* Расшифровка цифр/букв на карточке */}
              {Array.isArray(em.callouts) && em.callouts.length > 0 && (
                <div className={`rounded-2xl p-4 space-y-3 ${cardBg}`}>
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-[13px] font-semibold">
                      Обозначения на схеме ({em.callouts.length})
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setQuizCallouts((prev) => !prev);
                        setRevealedCallouts({});
                      }}
                      style={
                        quizCallouts
                          ? { backgroundColor: accentSoftBg, color: readableAccent }
                          : undefined
                      }
                      className={`px-3 h-9 rounded-lg text-[12px] font-medium shrink-0 transition-colors ${
                        quizCallouts ? '' : subCardBg
                      }`}
                    >
                      {quizCallouts ? 'Показать все' : 'Скрыть подписи'}
                    </button>
                  </div>

                  <div className="space-y-1.5">
                    {em.callouts.map((c, idx) => {
                      const isHidden = quizCallouts && !revealedCallouts[idx];
                      return (
                        <button
                          key={`${c.label}-${idx}`}
                          type="button"
                          onClick={() => {
                            if (!quizCallouts) return;
                            setRevealedCallouts((prev) => ({ ...prev, [idx]: !prev[idx] }));
                          }}
                          className={`w-full min-h-[44px] px-3 py-2 rounded-xl flex items-start gap-2.5 text-left ${subCardBg} ${
                            quizCallouts ? 'cursor-pointer active:scale-[0.99] transition-transform' : 'cursor-default'
                          }`}
                        >
                          <span
                            className="shrink-0 min-w-[28px] px-1.5 h-6 rounded-md font-mono text-[12px] font-medium tabular-nums flex items-center justify-center mt-0.5"
                            style={{ backgroundColor: accentSoftBg, color: readableAccent }}
                          >
                            {c.label}
                          </span>
                          <span className={`text-[13px] leading-snug ${isHidden ? subtleText : ''}`}>
                            {isHidden ? 'Нажмите, чтобы проверить себя' : c.text}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* На чём ловят */}
              {em.examTrap && (
                <div
                  className={`relative overflow-hidden rounded-2xl p-4 pl-5 space-y-1 ${
                    isDark
                      ? 'bg-[#1D1810] border border-amber-500/25'
                      : 'bg-amber-50 border border-amber-300/70'
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className="absolute inset-y-0 left-0 w-[3px]"
                    style={{ backgroundColor: '#D97706' }}
                  />
                  <div
                    className={`flex items-center gap-1.5 text-[12px] font-semibold ${
                      isDark ? 'text-amber-300' : 'text-amber-800'
                    }`}
                  >
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
                    <span>На чём ловят на зачёте</span>
                  </div>
                  <p
                    className={`text-[13px] leading-relaxed ${
                      isDark ? 'text-amber-100/90' : 'text-amber-950'
                    }`}
                  >
                    {em.examTrap}
                  </p>
                </div>
              )}

              {/* Описание и функции */}
              <div className={`rounded-2xl p-4 space-y-2 ${cardBg}`}>
                <div className="text-[13px] font-semibold">Описание и функции</div>
                <p className={`text-[13px] leading-relaxed whitespace-pre-line ${mutedText}`}>
                  {em.description}
                </p>
              </div>

              {/* Связанные препараты */}
              {onOpenRelatedSlide && Array.isArray(em.relatedSlideIds) && em.relatedSlideIds.length > 0 && (
                <div className={`rounded-2xl p-4 space-y-2 ${cardBg}`}>
                  <div className="text-[13px] font-semibold">Связанные микропрепараты</div>
                  <div className="flex flex-wrap gap-2">
                    {em.relatedSlideIds.map((slideId) => {
                      const num = slideId.replace('slide_', '');
                      return (
                        <button
                          key={slideId}
                          type="button"
                          onClick={() => onOpenRelatedSlide(slideId)}
                          style={{ backgroundColor: accentSoftBg, color: readableAccent }}
                          className="h-11 px-3 rounded-xl text-[13px] font-medium flex items-center gap-1.5 tabular-nums transition-transform active:scale-95"
                        >
                          <Microscope className="w-4 h-4 shrink-0" strokeWidth={1.5} />
                          <span>Препарат №{num}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Кнопки самооценки в слепом режиме */}
              {blindMode && (
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <button
                    type="button"
                    onClick={goNext}
                    disabled={!hasNext}
                    className={`h-11 rounded-xl text-[13px] font-medium transition-transform active:scale-[0.98] disabled:opacity-40 ${cardBg}`}
                  >
                    Повторить ещё
                  </button>
                  <button
                    type="button"
                    onClick={handleKnowAndNext}
                    style={{ backgroundColor: accentHex, color: textOnAccent }}
                    className="h-11 rounded-xl text-[13px] font-medium transition-transform active:scale-[0.98]"
                  >
                    {hasNext ? 'Знаю — дальше' : 'Знаю — готово'}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default ElectronogramViewerModal;
