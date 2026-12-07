/**
 * Entrega um arquivo gerado no navegador (ex.: o PDF do jornal) para a pessoa salvar.
 *
 * No site, é o download comum do navegador (um link <a download> clicado por código).
 * Dentro do Claude, a página não pode baixar nada sozinha: ela pede ao Claude
 * (capacidade "downloads"), que mostra uma confirmação antes de salvar.
 *
 * @param {string} filename  nome sugerido, com extensão
 * @param {Blob} blob
 * @returns {Promise<void>}  rejeita com uma mensagem em português se não deu para salvar
 */
export async function saveFile(filename, blob) {
  if (window.claude?.use) {
    const downloads = await window.claude.use('downloads');
    if (!downloads) throw new Error('esta tela do Claude não deixa salvar arquivos; abra o Argos no navegador ou no computador');
    try {
      await downloads.save({ filename, data: blob });
    } catch (error) {
      throw new Error(DOWNLOAD_ERRORS[error?.code] ?? `o arquivo não foi salvo (${error?.code ?? error?.message ?? 'erro'})`);
    }
    return;
  }
  const url = URL.createObjectURL(blob);
  const link = Object.assign(document.createElement('a'), { href: url, download: filename });
  document.body.append(link);
  link.click();
  link.remove();
  // O navegador precisa de um instante para começar o download antes de soltar o arquivo.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Por que o Claude não salvou, em português. */
const DOWNLOAD_ERRORS = {
  declined: 'você cancelou o download',
  host_unavailable: 'o app do Claude neste aparelho não salva arquivos; abra o Argos no navegador ou no computador',
  rate_limited: 'muitos downloads seguidos; espere um pouco e tente de novo',
  too_large: 'o arquivo ficou grande demais para salvar',
  unavailable: 'esta tela do Claude não deixa salvar arquivos agora',
  not_granted: 'o Claude não deu permissão para salvar arquivos',
};
