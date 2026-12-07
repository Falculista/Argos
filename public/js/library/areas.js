/**
 * Áreas do conhecimento e seus tópicos, usados para escolher o que buscar
 * (Materiais e busca de artigos). É só uma lista: para incluir uma área ou um
 * tópico, basta acrescentar aqui.
 *
 * Cada área tem grupos de tópicos. Um grupo sem nome ('') mostra os tópicos direto;
 * nas áreas grandes (Física, Matemática, Química) os grupos seguem as disciplinas
 * da faculdade, como "Física 1 · Mecânica".
 */
export const AREAS = [
  {
    id: 'neuro',
    name: 'Neurociência',
    groups: [
      {
        name: '',
        topics: [
          'Neurociência geral', 'Sono', 'Exercício físico', 'Aprendizagem', 'Memória', 'Atenção', 'Emoções',
          'Estresse e ansiedade', 'Neuroplasticidade', 'Tomada de decisão', 'Motivação', 'Desenvolvimento do cérebro',
        ],
      },
    ],
  },
  {
    id: 'psico',
    name: 'Psicologia',
    groups: [
      {
        name: '',
        topics: [
          'Psicologia cognitiva', 'Psicologia comportamental', 'Psicologia social', 'Psicologia do desenvolvimento',
          'Psicologia clínica', 'Personalidade', 'Hábitos', 'Procrastinação',
        ],
      },
    ],
  },
  {
    id: 'fisica',
    name: 'Física',
    groups: [
      { name: 'Física 1 · Mecânica', topics: ['Cinemática', 'Leis de Newton', 'Trabalho e energia', 'Momento linear e colisões', 'Rotação', 'Gravitação', 'Oscilações'] },
      { name: 'Física 2 · Ondas, fluidos e calor', topics: ['Ondas', 'Som e acústica', 'Fluidos', 'Calorimetria', 'Termodinâmica', 'Teoria cinética dos gases'] },
      { name: 'Física 3 · Eletromagnetismo', topics: ['Eletrostática', 'Circuitos elétricos', 'Magnetismo', 'Indução eletromagnética', 'Equações de Maxwell'] },
      { name: 'Física 4 · Óptica e física moderna', topics: ['Óptica geométrica', 'Óptica física', 'Relatividade', 'Física quântica', 'Física nuclear'] },
      { name: 'Física avançada', topics: ['Mecânica clássica analítica', 'Mecânica quântica', 'Física estatística', 'Eletrodinâmica', 'Astrofísica e cosmologia'] },
    ],
  },
  {
    id: 'matematica',
    name: 'Matemática',
    groups: [
      { name: 'Básica', topics: ['Álgebra', 'Funções', 'Geometria', 'Trigonometria', 'Lógica e conjuntos'] },
      { name: 'Cálculo', topics: ['Cálculo 1 · limites e derivadas', 'Cálculo 2 · integrais e séries', 'Cálculo 3 · várias variáveis', 'Cálculo vetorial', 'Equações diferenciais'] },
      { name: 'Álgebra e análise', topics: ['Álgebra linear', 'Análise real', 'Álgebra abstrata', 'Análise complexa', 'Teoria dos números'] },
      { name: 'Aplicada', topics: ['Matemática discreta', 'Métodos numéricos', 'Otimização', 'Teoria dos grafos'] },
    ],
  },
  {
    id: 'estatistica',
    name: 'Estatística e método',
    groups: [
      {
        name: '',
        topics: [
          'Probabilidade', 'Estatística descritiva', 'Inferência e testes de hipótese', 'Regressão',
          'Estatística bayesiana', 'Metanálise', 'Desenho de experimentos', 'Método científico',
        ],
      },
    ],
  },
  {
    id: 'quimica',
    name: 'Química',
    groups: [
      { name: 'Química geral', topics: ['Estrutura atômica', 'Tabela periódica', 'Ligações químicas', 'Estequiometria', 'Soluções'] },
      { name: 'Físico-química', topics: ['Termoquímica', 'Cinética química', 'Equilíbrio químico', 'Eletroquímica'] },
      { name: 'Química orgânica', topics: ['Funções orgânicas', 'Reações orgânicas', 'Isomeria', 'Polímeros'] },
      { name: 'Inorgânica e analítica', topics: ['Química inorgânica', 'Química analítica', 'Espectroscopia'] },
    ],
  },
  {
    id: 'biologia',
    name: 'Biologia',
    groups: [
      {
        name: '',
        topics: [
          'Biologia celular', 'Biologia molecular', 'Bioquímica', 'Genética', 'Evolução', 'Ecologia',
          'Fisiologia humana', 'Microbiologia', 'Imunologia', 'Botânica', 'Zoologia',
        ],
      },
    ],
  },
  {
    id: 'saude',
    name: 'Medicina e saúde',
    groups: [
      { name: '', topics: ['Nutrição', 'Fisiologia do exercício', 'Farmacologia', 'Epidemiologia', 'Saúde mental', 'Cardiologia'] },
    ],
  },
  {
    id: 'computacao',
    name: 'Computação',
    groups: [
      {
        name: '',
        topics: [
          'Programação', 'Algoritmos e estruturas de dados', 'Inteligência artificial', 'Aprendizado de máquina',
          'Teoria da computação', 'Redes', 'Bancos de dados',
        ],
      },
    ],
  },
  {
    id: 'astronomia',
    name: 'Astronomia',
    groups: [
      { name: '', topics: ['Sistema solar', 'Estrelas', 'Galáxias', 'Cosmologia', 'Exoplanetas', 'Astrobiologia'] },
    ],
  },
  {
    id: 'filosofia',
    name: 'Filosofia',
    groups: [
      { name: '', topics: ['Lógica', 'Filosofia da ciência', 'Epistemologia', 'Filosofia da mente', 'Ética'] },
    ],
  },
  {
    id: 'humanas',
    name: 'Ciências humanas',
    groups: [
      { name: '', topics: ['História', 'História da ciência', 'Economia', 'Sociologia', 'Linguística'] },
    ],
  },
];
