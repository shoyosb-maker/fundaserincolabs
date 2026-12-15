"""Lee un libro de Excel y lo entrega como JSON por la salida estándar.

Uso: python tools/leer-xlsx.py <archivo.xlsx>

Devuelve { "hoja": [[celda, ...], ...] } con una lista por fila. Requiere
openpyxl (pip install openpyxl). Lo usa tools/importar-base-maestra.js para no
depender de paquetes de Excel dentro del servidor Node.
"""

import datetime
import json
import sys

import openpyxl


def valor(celda):
    if celda is None:
        return None
    if isinstance(celda, (datetime.datetime, datetime.date, datetime.time)):
        return str(celda)
    if isinstance(celda, bool):
        return celda
    if isinstance(celda, (int, float, str)):
        return celda
    return str(celda)


def main():
    if len(sys.argv) < 2:
        sys.stderr.write("Falta la ruta del archivo .xlsx\n")
        return 2
    wb = openpyxl.load_workbook(sys.argv[1], read_only=True, data_only=True)
    libro = {}
    for hoja in wb.worksheets:
        libro[hoja.title] = [[valor(c) for c in fila] for fila in hoja.iter_rows(values_only=True)]
    json.dump(libro, sys.stdout, ensure_ascii=True, separators=(",", ":"))
    return 0


if __name__ == "__main__":
    sys.exit(main())
