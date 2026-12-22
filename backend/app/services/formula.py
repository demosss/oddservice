import ast
import math
from typing import Any

ALLOWED_FUNCTIONS: dict[str, Any] = {
    "sqrt": math.sqrt,
    "min": min,
    "max": max,
    "abs": abs,
    "sin": math.sin,
    "cos": math.cos,
    "arcsin": math.asin,
    "degrees": math.degrees,
    "radians": math.radians,
}

ALLOWED_BINARY_OPERATORS = (ast.Add, ast.Sub, ast.Mult, ast.Div, ast.Pow)
ALLOWED_UNARY_OPERATORS = (ast.UAdd, ast.USub)


class FormulaError(ValueError):
    """Ошибка безопасного вычисления формулы."""


def _evaluate_node(node: ast.AST, variables: dict[str, float]) -> float:
    if isinstance(node, ast.Expression):
        return _evaluate_node(node.body, variables)
    if isinstance(node, ast.Constant):
        if isinstance(node.value, bool) or not isinstance(node.value, int | float):
            raise FormulaError("В формуле допускаются только числовые константы")
        return float(node.value)
    if isinstance(node, ast.Name):
        if node.id not in variables:
            raise FormulaError(f"Неизвестная переменная «{node.id}»")
        value = variables[node.id]
        if isinstance(value, bool) or not isinstance(value, int | float):
            raise FormulaError(f"Значение переменной «{node.id}» должно быть числом")
        number = float(value)
        if not math.isfinite(number):
            raise FormulaError(f"Значение переменной «{node.id}» должно быть конечным числом")
        return number
    if isinstance(node, ast.BinOp):
        if not isinstance(node.op, ALLOWED_BINARY_OPERATORS):
            raise FormulaError("Операция не разрешена в формуле")
        left = _evaluate_node(node.left, variables)
        right = _evaluate_node(node.right, variables)
        if isinstance(node.op, ast.Add):
            return left + right
        if isinstance(node.op, ast.Sub):
            return left - right
        if isinstance(node.op, ast.Mult):
            return left * right
        if isinstance(node.op, ast.Div):
            if right == 0:
                raise FormulaError("Деление на ноль в формуле")
            return left / right
        try:
            result = left**right
        except (OverflowError, ZeroDivisionError, ValueError) as exc:
            raise FormulaError(f"Ошибка возведения в степень: {exc}") from exc
        if isinstance(result, complex) or not math.isfinite(result):
            raise FormulaError("Недопустимый результат возведения в степень")
        return float(result)
    if isinstance(node, ast.UnaryOp):
        if not isinstance(node.op, ALLOWED_UNARY_OPERATORS):
            raise FormulaError("Унарная операция не разрешена в формуле")
        operand = _evaluate_node(node.operand, variables)
        return operand if isinstance(node.op, ast.UAdd) else -operand
    if isinstance(node, ast.Call):
        if not isinstance(node.func, ast.Name) or node.func.id not in ALLOWED_FUNCTIONS:
            name = node.func.id if isinstance(node.func, ast.Name) else "?"
            raise FormulaError(f"Функция «{name}» не разрешена в формуле")
        if node.keywords:
            raise FormulaError("Именованные аргументы в формуле не допускаются")
        arguments = [_evaluate_node(argument, variables) for argument in node.args]
        if not arguments:
            raise FormulaError(f"Функция «{node.func.id}» требует аргументы")
        try:
            result = ALLOWED_FUNCTIONS[node.func.id](*arguments)
        except (ValueError, TypeError, ZeroDivisionError) as exc:
            raise FormulaError(f"Ошибка вычисления функции «{node.func.id}»: {exc}") from exc
        if isinstance(result, bool) or not isinstance(result, int | float):
            raise FormulaError(f"Функция «{node.func.id}» вернула нечисловое значение")
        number = float(result)
        if not math.isfinite(number):
            raise FormulaError(f"Функция «{node.func.id}» вернула недопустимое значение")
        return number
    raise FormulaError(f"Недопустимый элемент формулы: {type(node).__name__}")


def evaluate_formula(expression: str, variables: dict[str, float]) -> float:
    """Безопасно вычисляет арифметическую формулу с переменными."""
    if not isinstance(expression, str) or not expression.strip():
        raise FormulaError("Пустая формула")
    try:
        tree = ast.parse(expression.strip(), mode="eval")
    except SyntaxError as exc:
        raise FormulaError(f"Синтаксическая ошибка в формуле: {exc.msg}") from exc
    try:
        result = _evaluate_node(tree, variables)
    except FormulaError:
        raise
    except (OverflowError, ZeroDivisionError, ValueError) as exc:
        raise FormulaError(f"Ошибка вычисления формулы: {exc}") from exc
    if not math.isfinite(result):
        raise FormulaError("Результат формулы не является конечным числом")
    return float(result)


__all__ = ["ALLOWED_FUNCTIONS", "FormulaError", "evaluate_formula"]
