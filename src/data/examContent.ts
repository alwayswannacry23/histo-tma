// src/data/examContent.ts
// Адаптер полного набора кафедральных электроннограмм (52 шт.) и экзаменационных билетов (94 шт.)

import { ELECTRONOGRAMS as RAW_ELECTRONOGRAMS } from './electronogramsData';
import { EXAM_QUESTIONS as RAW_EXAM_QUESTIONS } from './examQuestionsData';

export interface ElectronogramItem {
  id: string;
  number: number;
  d4Number?: number;
  diagnosticIds?: (1 | 2 | 3 | 4)[];
  title: string;
  topic: string;
  imageUrl?: string;
  markers: string[];
  callouts?: { label: string; text: string }[];
  description: string;
  keyFeature?: string;
  examTrap?: string;
  relatedSlideIds?: string[];
}

export interface ExamTicketItem {
  id: string;
  number: number;
  block: 'Цитология' | 'Эмбриология' | 'Общая гистология' | 'Частная гистология';
  question: string;
  answer: string;
  keyTip?: string;
}

export const ELECTRONOGRAMS: ElectronogramItem[] = RAW_ELECTRONOGRAMS.map((em) => ({
  id: em.id,
  number: em.number,
  d4Number: em.d4Number,
  diagnosticIds: em.diagnosticIds,
  title: em.title,
  topic: em.sectionName || 'Гистология',
  imageUrl: em.imageUrl,
  markers: em.markers || [],
  callouts: em.callouts,
  keyFeature: em.keyFeature,
  examTrap: em.examTrap,
  relatedSlideIds: em.relatedSlideIds,
  description: [
    em.description,
    em.functionText ? `Функции: ${em.functionText}` : null,
  ]
    .filter(Boolean)
    .join('\n\n'),
}));

const SECTION_TO_BLOCK: Record<
  string,
  'Цитология' | 'Эмбриология' | 'Общая гистология' | 'Частная гистология'
> = {
  cytology: 'Цитология',
  embryology: 'Эмбриология',
  general: 'Общая гистология',
  private: 'Частная гистология',
};

export const EXAM_TICKETS: ExamTicketItem[] = RAW_EXAM_QUESTIONS.map((q) => ({
  id: q.id,
  number: q.number,
  block: SECTION_TO_BLOCK[q.section] || 'Общая гистология',
  question: q.question,
  answer: q.summaryAnswer,
  keyTip:
    q.plan && q.plan.length > 0
      ? `План ответа: ${q.plan.join('; ')}`
      : q.keyTerms && q.keyTerms.length > 0
      ? `Ключевые термины: ${q.keyTerms.join(', ')}`
      : undefined,
}));
