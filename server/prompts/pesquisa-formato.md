FORMATO DA RESPOSTA
Depois de pesquisar, sua resposta final deve ser SÓ um objeto JSON, sem texto antes ou depois, neste formato:

{
  "itens": [
    {
      "titulo": "título do artigo, livro ou material",
      "link": "https://... (vazio se não tiver certeza)",
      "fonte": "autores, periódico, editora ou instituição",
      "data": "data ou ano de publicação",
      "resumo": "2 ou 3 frases",
      "etiquetas": ["tipo", "amostra ou nível", "..."],
      "qualidade": { "nivel": "alta | média | baixa", "motivo": "uma frase" }
    }
  ],
  "observacao": "uma frase opcional sobre a busca (ex.: pouca evidência recente sobre o tema)"
}
