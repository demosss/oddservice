import math


def regularized_upper_gamma(a: float, x: float) -> float:
    """Регуляризованная верхняя неполная гамма-функция Q(a, x) без внешних библиотек."""
    if a <= 0:
        raise ValueError("Параметр a должен быть положительным")
    if x < 0:
        raise ValueError("Параметр x не может быть отрицательным")
    if x == 0:
        return 1.0
    if x < a + 1.0:
        # Ряд для P(a, x), затем Q = 1 - P.
        ap = a
        term = 1.0 / a
        total = term
        for _ in range(10000):
            ap += 1.0
            term *= x / ap
            total += term
            if abs(term) < abs(total) * 1e-15:
                break
        lower = total * math.exp(-x + a * math.log(x) - math.lgamma(a))
        return max(0.0, min(1.0, 1.0 - lower))

    # Цепная дробь для Q(a, x).
    tiny = 1e-300
    b = x + 1.0 - a
    c = 1.0 / tiny
    d = 1.0 / b
    h = d
    for index in range(1, 10000):
        an = -index * (index - a)
        b += 2.0
        d = an * d + b
        if abs(d) < tiny:
            d = tiny
        c = b + an / c
        if abs(c) < tiny:
            c = tiny
        d = 1.0 / d
        delta = d * c
        h *= delta
        if abs(delta - 1.0) < 1e-15:
            break
    result = math.exp(-x + a * math.log(x) - math.lgamma(a)) * h
    return max(0.0, min(1.0, result))


def chi2_sf(x: float, df: float) -> float:
    """Верхний хвост распределения хи-квадрат: P(X > x)."""
    if df <= 0:
        raise ValueError("Число степеней свободы должно быть положительным")
    if x <= 0:
        return 1.0
    return regularized_upper_gamma(df / 2.0, x / 2.0)


def _average_ranks(values: list[float]) -> tuple[list[float], list[int]]:
    """Ранги по убыванию значений: высокое значение получает меньший ранг, связи получают средний ранг."""
    n = len(values)
    order = sorted(range(n), key=lambda index: -values[index])
    ranks = [0.0] * n
    tie_sizes: list[int] = []
    position = 0
    while position < n:
        end = position
        while end + 1 < n and values[order[end + 1]] == values[order[position]]:
            end += 1
        size = end - position + 1
        average = (position + 1 + end + 1) / 2.0
        for index in range(position, end + 1):
            ranks[order[index]] = average
        if size > 1:
            tie_sizes.append(size)
        position = end + 1
    return ranks, tie_sizes


def kendall_w(scores: dict[str, list[int]]) -> tuple[float, float, float]:
    """Коэффициент конкордации Кендалла с поправкой на связи.

    Вход: словарь «эксперт → оценки параметров» в едином порядке параметров.
    Выход: (W, χ², p-значение).
    """
    experts = list(scores.values())
    m = len(experts)
    if m == 0:
        return 0.0, 0.0, 1.0
    n = len(experts[0])
    if n == 0 or any(len(values) != n for values in experts):
        return 0.0, 0.0, 1.0
    if n == 1:
        return 0.0, 0.0, 1.0

    rank_sums = [0.0] * n
    tie_correction = 0.0
    for values in experts:
        ranks, tie_sizes = _average_ranks(list(values))
        for index, rank in enumerate(ranks):
            rank_sums[index] += rank
        for size in tie_sizes:
            tie_correction += size**3 - size

    mean_rank = m * (n + 1) / 2.0
    s_value = sum((rank_sum - mean_rank) ** 2 for rank_sum in rank_sums)
    denominator = (m**2) * (n**3 - n) - m * tie_correction
    if denominator == 0:
        w_value = 0.0
    else:
        w_value = 12.0 * s_value / denominator
    chi_square = m * (n - 1) * w_value
    p_value = chi2_sf(chi_square, n - 1) if chi_square > 0 else 1.0
    return w_value, chi_square, p_value


def cohen_kappa(pairs: list[tuple[str, str]]) -> tuple[float, dict]:
    """Коэффициент согласия Коэна и матрица согласия для двух оценщиков."""
    labels = sorted({label for pair in pairs for label in pair})
    counts = [[0 for _ in labels] for _ in labels]
    index = {label: position for position, label in enumerate(labels)}
    for first, second in pairs:
        counts[index[first]][index[second]] += 1
    total = len(pairs)
    matrix = {
        "labels": labels,
        "counts": counts,
        "by_label": {
            row_label: {
                column_label: counts[row_index][column_index]
                for column_index, column_label in enumerate(labels)
            }
            for row_index, row_label in enumerate(labels)
        },
    }
    if total == 0 or not labels:
        matrix.update({"total": total, "observed_agreement": 0.0, "expected_agreement": 0.0})
        return 0.0, matrix

    observed = sum(counts[i][i] for i in range(len(labels))) / total
    row_totals = [sum(row) for row in counts]
    column_totals = [sum(counts[i][j] for i in range(len(labels))) for j in range(len(labels))]
    expected = sum(
        row_totals[i] * column_totals[i] for i in range(len(labels))
    ) / (total * total)
    matrix.update(
        {
            "total": total,
            "observed_agreement": observed,
            "expected_agreement": expected,
        }
    )
    if abs(1.0 - expected) < 1e-12:
        kappa = 1.0 if observed >= 1.0 - 1e-12 else 0.0
    else:
        kappa = (observed - expected) / (1.0 - expected)
    return kappa, matrix
