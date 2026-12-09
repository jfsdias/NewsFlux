"""Golden-set check for the story reranker: does it call the same event "same" and only that?

Run inside the ranker container (it reads the same environment and key file as the server):

    docker exec -i newsflux-story-ranker python -m services.story_ranker.eval_reranker

It sends the 60 invented headline pairs below once (three batches, a few thousand tokens: well under one cent on
mistral-small) and prints precision, recall, the pairs it got wrong and EVAL=PASS or EVAL=FAIL. Run it after any
change of reranker model, prompt or batch size. The headlines are invented; none comes from a real feed.

Categories: common same-event pairs (paraphrases, other wording, other language), different events that share a
topic, and adversarial pairs: the same company, person or place in two different events, or two steps of one
story (announced vs. completed) that the Reader must keep apart.
"""

from __future__ import annotations

import sys
import time
from typing import Sequence

from services.story_ranker.adapters import build_reranker

MIN_PRECISION = 0.9  # a wrong group hides a story under another: costlier than a missed group
MIN_RECALL = 0.75
SAME_THRESHOLD = 2.125  # the Reader's mean-logit threshold

# (headline A, headline B, same event?, category)
GOLDEN_PAIRS: list[tuple[str, str, bool, str]] = [
    # common: same event, reworded
    ("Prefeitura de Vale Azul anuncia tarifa zero nos ônibus a partir de março", "Ônibus de Vale Azul terão tarifa zero desde março, diz prefeitura", True, "common"),
    ("Banco Central eleva a Selic para 12,25% ao ano", "Copom sobe juros básicos para 12,25%", True, "common"),
    ("Incêndio atinge galpão no porto de Itamar; não há feridos", "Galpão pega fogo no porto de Itamar, bombeiros controlam chamas", True, "common"),
    ("Orbita Mobile lança o celular Nova 5 com bateria de 6.000 mAh", "Nova 5, novo celular da Orbita Mobile, chega com bateria de 6.000 mAh", True, "common"),
    ("STF julga hoje recurso sobre piso salarial dos professores", "Supremo analisa nesta quarta recurso do piso dos professores", True, "common"),
    ("Clube Atlético Serrano demite o técnico após quinta derrota", "Serrano anuncia saída do treinador depois de cinco derrotas seguidas", True, "common"),
    ("Chuva forte deixa 300 desalojados em Rio Claro do Sul", "Temporal em Rio Claro do Sul desaloja 300 pessoas", True, "common"),
    ("Linha 4 do metrô de Porto Novo tem falha e opera com atraso", "Falha na Linha 4 atrasa o metrô de Porto Novo nesta manhã", True, "common"),
    ("Governo libera R$ 2 bilhões para obras em rodovias federais", "União anuncia R$ 2 bi para rodovias federais", True, "common"),
    ("Vaxa Labs pede registro de vacina contra dengue à Anvisa", "Anvisa recebe pedido da Vaxa Labs para vacina da dengue", True, "common"),
    ("Tribunal de Justiça de Santa Rita suspende concurso para juiz", "TJ de Santa Rita suspende concurso da magistratura", True, "common"),
    ("Aeroporto de Campo Verde fecha por neblina e cancela 40 voos", "Neblina fecha aeroporto de Campo Verde; 40 voos cancelados", True, "common"),
    # common: same event, other language
    ("Orbita Mobile unveils the Nova 5 phone with a 6,000 mAh battery", "Orbita Mobile lança o celular Nova 5 com bateria de 6.000 mAh", True, "cross-language"),
    ("Central bank raises Selic rate to 12.25%", "Banco Central eleva a Selic para 12,25% ao ano", True, "cross-language"),
    ("Earthquake of magnitude 6.1 hits northern Chile", "Terremoto de magnitude 6,1 atinge o norte do Chile", True, "cross-language"),
    ("Helix Motors recalls 80,000 cars over brake fault", "Helix Motors convoca recall de 80 mil carros por falha nos freios", True, "cross-language"),
    ("Streamly raises subscription prices in Brazil", "Streamly aumenta preço das assinaturas no Brasil", True, "cross-language"),
    ("Pinewood Studios delays the release of 'Lost Harbor' to 2027", "Lançamento de 'Lost Harbor' é adiado para 2027 pela Pinewood Studios", True, "cross-language"),
    # common: different events, same broad topic
    ("Banco Central eleva a Selic para 12,25% ao ano", "Inflação de novembro fica em 0,4%, diz IBGE", False, "topic"),
    ("Chuva forte deixa 300 desalojados em Rio Claro do Sul", "Seca reduz nível de reservatórios em Monte Alto", False, "topic"),
    ("Orbita Mobile lança o celular Nova 5", "Kappa Devices apresenta tablet com tela de 13 polegadas", False, "topic"),
    ("Clube Atlético Serrano demite o técnico", "Esporte Vale Azul contrata atacante argentino", False, "topic"),
    ("STF julga recurso sobre piso dos professores", "Câmara aprova projeto de reforma do ensino médio", False, "topic"),
    ("Helix Motors recalls 80,000 cars over brake fault", "Electric car sales grow 30% in Europe", False, "topic"),
    ("Aeroporto de Campo Verde fecha por neblina", "Companhia aérea Celeste anuncia nova rota para Lisboa", False, "topic"),
    ("Streamly raises subscription prices in Brazil", "Streamly's new series breaks viewing record", False, "topic"),
    ("Terremoto atinge o norte do Chile", "Vulcão entra em erupção na Indonésia", False, "topic"),
    ("Vaxa Labs pede registro de vacina contra dengue", "Casos de dengue caem 20% em Porto Novo", False, "topic"),
    ("Linha 4 do metrô de Porto Novo tem falha", "Porto Novo inaugura ciclovia na avenida central", False, "topic"),
    ("Governo libera R$ 2 bilhões para rodovias", "Pedágio da BR-900 fica 5% mais caro", False, "topic"),
    ("Tribunal de Justiça de Santa Rita suspende concurso", "OAB de Santa Rita elege nova diretoria", False, "topic"),
    ("Pinewood Studios delays 'Lost Harbor' to 2027", "'Lost Harbor' trailer released", False, "topic"),
    # adversarial: same company, person or place; different event
    ("Orbita Mobile lança o celular Nova 5", "Orbita Mobile demite 1.200 funcionários", False, "same-entity"),
    ("Helix Motors recalls 80,000 cars over brake fault", "Helix Motors reports record quarterly profit", False, "same-entity"),
    ("Prefeito de Vale Azul anuncia tarifa zero nos ônibus", "Prefeito de Vale Azul é alvo de operação da polícia", False, "same-entity"),
    ("Banco Central eleva a Selic para 12,25%", "Banco Central lança nova cédula de R$ 200", False, "same-entity"),
    ("Clube Atlético Serrano demite o técnico", "Atlético Serrano vence clássico por 3 a 0", False, "same-entity"),
    ("Incêndio atinge galpão no porto de Itamar", "Porto de Itamar bate recorde de exportação de soja", False, "same-entity"),
    ("Streamly raises subscription prices in Brazil", "Streamly raises subscription prices in Mexico", False, "same-entity"),
    ("Chuva deixa 300 desalojados em Rio Claro do Sul", "Chuva deixa 120 desalojados em Monte Alto", False, "same-entity"),
    ("STF julga recurso sobre piso dos professores", "STF julga recurso sobre aposentadoria de policiais", False, "same-entity"),
    ("Earthquake hits northern Chile", "Chile elects new president", False, "same-entity"),
    ("Governadora Lúcia Prado sanciona lei do passe livre estudantil", "Governadora Lúcia Prado viaja à China em missão comercial", False, "same-entity"),
    ("Vaxa Labs pede registro de vacina contra dengue à Anvisa", "Vaxa Labs compra fábrica em Minas Gerais", False, "same-entity"),
    # adversarial: two steps of one story, or a follow-up
    ("Kappa Devices anuncia compra da Nimbus Cloud por US$ 4 bilhões", "Kappa Devices conclui a compra da Nimbus Cloud", False, "follow-up"),
    ("Governo envia ao Congresso projeto do novo arcabouço", "Senado aprova o novo arcabouço fiscal", False, "follow-up"),
    ("Furacão Elsa se forma no Atlântico", "Furacão Elsa toca o solo na Flórida", False, "follow-up"),
    ("Helix Motors announces 80,000-car recall", "Helix Motors recall: owners can book repairs from Monday", False, "follow-up"),
    ("Clube Atlético Serrano demite o técnico", "Atlético Serrano anuncia novo técnico", False, "follow-up"),
    ("Polícia prende suspeito de assalto a banco em Itamar", "Suspeito de assalto em Itamar é solto pela Justiça", False, "follow-up"),
    # adversarial: same event, very different wording or framing
    ("Selic vai a 12,25%: o que muda no seu financiamento", "Banco Central eleva a Selic para 12,25% ao ano", True, "framing"),
    ("Por que o Copom subiu os juros de novo", "Copom eleva a taxa básica para 12,25%", True, "framing"),
    ("Moradores de Rio Claro do Sul deixam suas casas após temporal", "Chuva forte deixa 300 desalojados em Rio Claro do Sul", True, "framing"),
    ("Nova 5: tudo o que se sabe sobre o celular da Orbita", "Orbita Mobile lança o celular Nova 5 com bateria de 6.000 mAh", True, "framing"),
    ("Kappa Devices to buy Nimbus Cloud for $4 billion", "Kappa Devices anuncia compra da Nimbus Cloud por US$ 4 bilhões", True, "framing"),
    ("Recall da Helix: 80 mil carros com freio defeituoso", "Helix Motors recalls 80,000 cars over brake fault", True, "framing"),
    # adversarial: near-identical wording, different numbers or places
    ("Concurso do TJ de Santa Rita tem 120 vagas", "Concurso do TJ de Santa Rita é suspenso", False, "near-duplicate"),
    ("Dólar fecha em alta de 1,2%", "Dólar fecha em queda de 0,8%", False, "near-duplicate"),
    ("Ibovespa sobe 2% com alta de bancos", "Ibovespa cai 2% com queda de bancos", False, "near-duplicate"),
    ("Neblina fecha aeroporto de Campo Verde", "Neblina fecha aeroporto de Monte Alto", False, "near-duplicate"),
]


def evaluate(labels: Sequence[bool], scores: Sequence[float], threshold: float = SAME_THRESHOLD) -> dict:
    """Precision and recall of `score > threshold` against the labels."""
    if len(labels) != len(scores):
        raise ValueError("labels and scores differ in length")
    predicted = [score > threshold for score in scores]
    true_positive = sum(1 for label, guess in zip(labels, predicted) if label and guess)
    false_positive = sum(1 for label, guess in zip(labels, predicted) if not label and guess)
    false_negative = sum(1 for label, guess in zip(labels, predicted) if label and not guess)
    precision = true_positive / (true_positive + false_positive) if true_positive + false_positive else 1.0
    recall = true_positive / (true_positive + false_negative) if true_positive + false_negative else 1.0
    wrong = [index for index, (label, guess) in enumerate(zip(labels, predicted)) if label != guess]
    return {
        "precision": precision,
        "recall": recall,
        "wrong": wrong,
        "passed": precision >= MIN_PRECISION and recall >= MIN_RECALL,
    }


def main() -> int:
    reranker = build_reranker()
    pairs = [(left, right) for left, right, _, _ in GOLDEN_PAIRS]
    labels = [same for _, _, same, _ in GOLDEN_PAIRS]
    started = time.monotonic()
    scores = reranker.score(pairs)
    elapsed = time.monotonic() - started
    failed_pairs = len(getattr(reranker, "_failed", {}))
    result = evaluate(labels, scores)
    print(f"PAIRS={len(pairs)} SAME={sum(labels)} SECONDS={elapsed:.1f} FAILED_BATCH_PAIRS={failed_pairs}")
    print(f"PRECISION={result['precision']:.2f} (min {MIN_PRECISION}) RECALL={result['recall']:.2f} (min {MIN_RECALL})")
    for index in result["wrong"]:
        left, right, same, category = GOLDEN_PAIRS[index]
        print(f"WRONG {category} expected={'same' if same else 'different'}: {left} || {right}")
    passed = result["passed"] and failed_pairs == 0
    print("EVAL=PASS" if passed else "EVAL=FAIL")
    return 0 if passed else 1


if __name__ == "__main__":
    sys.exit(main())
