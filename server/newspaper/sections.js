/**
 * Seções do jornal: uma por área do conhecimento, 10 notícias cada.
 *
 * "foco" diz ao buscador o que entra na seção e onde procurar. Para criar ou
 * tirar uma seção, basta mexer nesta lista (a tela do jornal se ajusta sozinha).
 */
export const NEWS_PER_SECTION = 10;

export const SECTIONS = [
  {
    id: 'neuro',
    nome: 'Neurociência e psicologia',
    foco: 'cérebro, comportamento, sono, aprendizagem, memória, emoções e saúde mental. Revistas como Neuron, Nature Human Behaviour, JAMA Psychiatry, Journal of Neuroscience, Translational Psychiatry e PNAS.',
  },
  {
    id: 'saude',
    nome: 'Medicina e saúde',
    foco: 'ensaios clínicos, nutrição, exercício, doenças, vacinas e saúde pública. Revistas como NEJM, The Lancet, JAMA, BMJ e Nature Medicine.',
  },
  {
    id: 'biologia',
    nome: 'Biologia e genética',
    foco: 'genética, evolução, ecologia, microbiologia, células e animais. Revistas como Nature, Science, Cell, eLife e Current Biology.',
  },
  {
    id: 'fisica',
    nome: 'Física',
    foco: 'física de partículas, quântica, matéria condensada, óptica e física aplicada. Fontes como Physical Review Letters, Nature Physics, CERN, Physics (APS) e arXiv.',
  },
  {
    id: 'espaco',
    nome: 'Astronomia e espaço',
    foco: 'astronomia, cosmologia, planetas, exoplanetas e missões espaciais. Fontes como NASA, ESA, The Astrophysical Journal, Nature Astronomy e arXiv (astro-ph).',
  },
  {
    id: 'quimica',
    nome: 'Química e materiais',
    foco: 'química, novos materiais, baterias, catálise e energia. Revistas como JACS, Nature Chemistry, Science e Chemical & Engineering News.',
  },
  {
    id: 'computacao',
    nome: 'Matemática e computação',
    foco: 'matemática, inteligência artificial, computação e computação quântica. Fontes como Quanta Magazine, arXiv, Nature, Science e anúncios de grandes laboratórios.',
  },
  {
    id: 'terra',
    nome: 'Clima e planeta Terra',
    foco: 'clima, oceanos, geologia, biodiversidade e meio ambiente. Revistas como Nature Climate Change, Nature Geoscience, Science e boletins da NOAA e do INPE.',
  },
];
