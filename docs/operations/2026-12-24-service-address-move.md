# NewsFlux — mudança de endereço do Miniflux, do LiteLLM ou do leitor

Procedimento para quando um desses serviços passa a atender em outro nome (domínio novo), sem mudar a arquitetura das chamadas. Os nomes abaixo são exemplos: endereços reais nunca entram no repositório.

## O que quebra se só as variáveis forem trocadas

1. **Aparelhos recusados.** Cada pedido do navegador ou do app declara o endereço do Miniflux em `X-NewsFlux-Miniflux-Server`. Os serviços aceitavam só um. Quem ainda não trocou o endereço no aparelho receberia 403 em resumos, ordenação, sinais e notificações.
2. **Histórico órfão.** Os sinais de leitura e as inscrições de notificação são guardados sob `sha256(endereço do Miniflux + usuário)`. Outro endereço é outra chave: os dados continuariam no disco, mas ninguém os encontraria.

`NEWSFLUX_AI_MINIFLUX_FORMER_BASE_URLS` resolve os dois: lista os endereços que **o mesmo Miniflux** já teve. Eles são aceitos do cliente, nunca chamados, e o que a conta tinha sob eles passa para o endereço atual (sinais no primeiro pedido da conta; inscrições quando o serviço inicia).

## Ordem

O endereço novo já deve responder com certificado válido e com a mesma lista de acesso. O primeiro item de cada lista de origens é o endereço novo, porque as verificações públicas usam a primeira.

Todos os comandos usam o mesmo `APPROVED_SHA`, o commit aprovado da `main`. Antes de começar, copiar o banco de cada serviço que guarda dados (sinais: `backup`; notificações: cópia do volume) e a configuração atual, e anotar onde ficaram.

| Ordem | Serviço               | Comando em `ops/deploy/`                                                                          | Variáveis que mudam                                                                                                                         |
| ----- | --------------------- | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| 1     | Sinais de leitura     | `reading-signals/deploy.sh backup`, depois `apply`                                                | `READING_SIGNALS_MINIFLUX_BASE_URL`, `READING_SIGNALS_FORMER_MINIFLUX_BASE_URLS`, `READING_SIGNALS_ALLOWED_WEB_ORIGINS`                     |
| 2     | Notificações          | `web-push/deploy.sh deploy`, depois `smoke`                                                       | as três de cima e `WEB_PUSH_VAPID_SUBJECT`, se o contato usa o nome antigo. As chaves VAPID não mudam                                       |
| 3     | Ordenação             | `story-ranker/deploy.sh apply`                                                                    | `STORY_RANKER_MINIFLUX_BASE_URL`, `STORY_RANKER_FORMER_MINIFLUX_BASE_URLS`, `STORY_RANKER_ALLOWED_WEB_ORIGINS`                              |
| 4     | Descobrir             | `discover/deploy.sh apply`                                                                        | `DISCOVER_MINIFLUX_BASE_URL`, `DISCOVER_FORMER_MINIFLUX_BASE_URLS`, `DISCOVER_ALLOWED_WEB_ORIGINS`                                          |
| 5     | Resumos (imagem nova) | `release-governance/ai-functional-release.sh`: `prepare`, `preflight`, `build`, `promote-summary` | nenhuma                                                                                                                                     |
| 6     | Resumos (endereços)   | `release-governance/ai-functional-release.sh summary-addresses`                                   | `SUMMARY_SET_MINIFLUX_BASE_URL`, `SUMMARY_SET_FORMER_MINIFLUX_BASE_URLS`, `SUMMARY_SET_ALLOWED_WEB_ORIGINS`, `SUMMARY_SET_LITELLM_BASE_URL` |

`preflight-summary-addresses` não altera nada. De dentro do Summary, com os clientes dele, prova que o Miniflux responde ele mesmo no nome novo (uma página de login na frente redireciona ou devolve HTML) e que o LiteLLM aceita a chave do serviço, e mostra o IP do outro lado. `summary-addresses` repete essas provas, aplica, confere cada origem com cada endereço do Miniflux e volta sozinho se algo falhar. Ele recusa a troca se o endereço do Miniflux em uso não estiver na lista `FORMER`.

Depois do passo 6, `promote-summary` e `all` com o mesmo `APPROVED_SHA` param em `LIVE_STATE_DOES_NOT_MATCH_RELEASE` sem mudar nada: a mudança de endereço é uma versão posterior à deles.

## LiteLLM pela rede privada

Com `NEWSFLUX_AI_LITELLM_PRIVATE_DOCKER_PEER=npm`, o Summary conecta em `https://npm` pelo nome do Docker e usa o host de `NEWSFLUX_AI_LITELLM_BASE_URL` só no cabeçalho `Host` e no TLS. Por isso o nome novo não precisa de uma entrada em `extra_hosts`, e o IP do proxy nessa rede pode mudar. O que precisa continuar fixo é o IP do Summary, que a lista de acesso do proxy libera.

## Voltar atrás

- Sinais, notificações, ordenação e Descobrir: rodar o mesmo comando com os endereços invertidos (o antigo como atual, o novo em `FORMER`). Os dados voltam para a chave antiga. O `rollback` desses scripts serve para uma imagem com defeito, não para isto: em sinais, ordenação e Descobrir ele mantém os endereços novos, e uma imagem anterior a esta mudança não conhece a lista de endereços antigos; em notificações ele para e remove o serviço (as inscrições ficam no volume).
- Resumos: `rollback-summary-addresses`, que desfaz uma mudança por vez, da mais recente para a mais antiga; se for o caso, depois `rollback-summary`, que só anda quando todas foram desfeitas. Se o Miniflux tiver sido recriado nesse meio tempo, o `rollback` para em `PROTECTED_SERVICE_DRIFT`: nesse caso, rodar `summary-addresses` de novo com os endereços invertidos.

## Encerrar a transição

Quando todos os aparelhos usarem o endereço novo, repetir os passos 1 a 4 e 6 só com a origem nova e com as listas `FORMER` vazias. Até lá, o nome antigo aparece de propósito em duas variáveis de cada serviço: a lista de origens e a de endereços anteriores.
