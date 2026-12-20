import type { CurriculumSectionId, TheorySection, TheoryTopic } from '../curriculumTypes';
import { THEORY_SECTIONS_META } from './meta.generated';

export const THEORY_SECTIONS: TheorySection[] = THEORY_SECTIONS_META;

export const ALL_THEORY_TOPICS = THEORY_SECTIONS.flatMap((s) => s.topics);

const LOADERS: Record<CurriculumSectionId, () => Promise<TheorySection>> = {
  sec_1_histotechnique: () => import('./01_histotechnique').then((m) => m.SECTION_HISTOTECHNIQUE),
  sec_2_cytology: () => import('./02_cytology').then((m) => m.SECTION_CYTOLOGY),
  sec_3_embryology: () => import('./03_embryology').then((m) => m.SECTION_EMBRYOLOGY),
  sec_4_general_histo: () => import('./04_general_histo').then((m) => m.SECTION_GENERAL_HISTO),
  sec_5_special_histo: () => import('./05_special_histo').then((m) => m.SECTION_SPECIAL_HISTO),
};

const cache = new Map<CurriculumSectionId, Promise<TheorySection>>();

export function loadTheorySection(id: CurriculumSectionId): Promise<TheorySection> {
  const existing = cache.get(id);
  if (existing) return existing;
  const loader = LOADERS[id];
  const promise = loader().catch((err) => {
    cache.delete(id);
    throw err;
  });
  cache.set(id, promise);
  return promise;
}

export async function loadTheoryTopic(topic: TheoryTopic): Promise<TheoryTopic> {
  const sec = await loadTheorySection(topic.sectionId);
  return sec.topics.find((t) => t.id === topic.id) ?? topic;
}
