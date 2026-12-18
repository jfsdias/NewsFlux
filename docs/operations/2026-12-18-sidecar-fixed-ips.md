# NewsFlux — IPs fixos dos sidecars

`2026-12-18/NEWSFLUX/SIDECAR-FIXED-IPS` · America/Bahia · Produção em HOLD

**Incidente relatado em 18/12.** Após o reinício, o Docker atribuiu ao Descobrir o endereço da Summary API. A API falhou com `Address already in use` e os resumos ficaram indisponíveis. A recuperação manual foi reportada com Summary em `.19`, Descobrir em `.22`, ranker em `.20` e sinais em `.21`.

**Confirmado no código.** Na base `6e3fcf2b`, os três sidecars usavam alocação dinâmica. O Compose do piloto versionado fixa o leitor, mas contém `summary_private: {}` para a Summary. O IP fixo da Summary é informação do ambiente de produção e exige conferência no host. O preflight protege `.18` e `.19` mesmo com os containers ausentes.

| Ordem | Script em `ops/deploy/`     | Alias                | Variável                    | Padrão          |
| ----- | --------------------------- | -------------------- | --------------------------- | --------------- |
| 1     | `discover/deploy.sh`        | `discover-headlines` | `DISCOVER_READER_IP`        | `10.254.254.28` |
| 2     | `story-ranker/deploy.sh`    | `story-ranker`       | `STORY_RANKER_READER_IP`    | `10.254.254.29` |
| 3     | `reading-signals/deploy.sh` | `reading-signals`    | `READING_SIGNALS_READER_IP` | `10.254.254.30` |

Os três últimos hosts de `10.254.254.16/28` ficam na rede privada do leitor. O proxy confiável continua sendo o leitor em `.18`. Os IPs de saída permanecem dinâmicos. Outros clientes dinâmicos ainda podem ocupar IPs livres, pois a rede não reserva uma faixa.

## Aplicação futura com autorização específica

1. Usar o checkout completo do SHA aprovado em `main`, Python 3 e Compose v2. Conferir os hashes abaixo e preservar os parâmetros validados de cada serviço, incluindo redes de saída, origens, limites e backend. Guardar apenas os resultados sanitizados das verificações.
2. Antes de começar e após **cada** aplicação, executar as verificações abaixo. Exigir leitor `.18`, Summary saudável em `.19` com IPAM fixo e resposta do leitor aos quatro endpoints. Parar se houver divergência.
3. Seguir a tabela, um serviço por vez. Para cada `script`, rodar `bash "$script" preflight`. O ranker faz uma sondagem descartável no backend. Só com `PREFLIGHT=PASS` e o IP esperado, executar `APPROVED_SHA="$sha" bash "$script" apply` e `bash "$script" status`. Exigir `APPLY=PASS`, saúde, alias e IP real e fixo do serviço antes de avançar. Em conflito, parar e identificar o ocupante. Não desconectar outros serviços.
4. Em falha, interromper a sequência. Se for necessário e autorizado reverter uma substituição, usar `APPROVED_SHA="$sha" bash "$script" rollback` no mesmo checkout e repetir as verificações. O rollback recupera a imagem e a política de IP anteriores, mantém os demais parâmetros da aplicação e preserva o volume dos sinais. Sem antecessor, remove o sidecar. Voltar à alocação dinâmica exige `.18` e `.19` ocupados e reabre o risco no próximo reinício. O último IP dinâmico pode mudar.

## Verificações somente leitura

```bash
net=newsflux_pilot_summary_private
docker network inspect -f '{{range .IPAM.Config}}{{println .Subnet .Gateway}}{{end}}' "$net"
docker ps -aq --filter "network=$net" | while read -r id; do
  docker inspect -f '{{.Name}} {{if .State.Health}}{{.State.Health.Status}}{{end}} {{with index .NetworkSettings.Networks "newsflux_pilot_summary_private"}}live={{.IPAddress}} fixed={{if .IPAMConfig}}{{.IPAMConfig.IPv4Address}}{{end}} aliases={{json .Aliases}}{{end}}' "$id"
done
for upstream in summary-api:8788 discover-headlines:8796 story-ranker:8787 reading-signals:8791; do
  docker exec newsflux wget -qO /dev/null -T 5 "http://$upstream/healthz" &&
    echo "$upstream OK" || { echo "$upstream FALHA"; break; }
done
```

## SHA-256 a partir da raiz do checkout

```text
e3af85acdbd07232b3b70fbb4c5af6028e154490110801e8afa8b605f8dbe74b  ops/deploy/discover/deploy.sh
d634f4eaaf0812208116fc7ceecc4da51fb1c0892909e849b2063747d241af56  ops/deploy/story-ranker/deploy.sh
b31948681ddd870dc60000a3e0e4d489addde8f34e0764741a3b2e761ddd2a11  ops/deploy/reading-signals/deploy.sh
40d30b05b6c67573dbb073aaf45c88158ce6eca6c9240fb32bae6186e5657d60  ops/deploy/sidecar_ip.py
83ac2a2c1b231c3a67c02fb12c6406359e66ef4e1b0ead7290ecc00029f6cef3  ops/deploy/reading-signals/compose.yaml
```
