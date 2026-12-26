import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'

import { DataTable, type DataTableColumn } from '@/components/common/DataTable'

interface Row {
  id: number
  code: string
  name: string
}

const columns: DataTableColumn<Row>[] = [
  {
    key: 'code',
    header: 'Идентификатор',
    render: (row) => row.code,
    sortValue: (row) => row.code,
  },
  {
    key: 'name',
    header: 'Название',
    render: (row) => row.name,
    sortValue: (row) => row.name,
  },
]

const rows: Row[] = [
  { id: 1, code: 'C1.visibility_m', name: 'Дальность видимости' },
  { id: 2, code: 'C1.wind_ms', name: 'Скорость ветра' },
]

describe('DataTable', () => {
  it('показывает пустое состояние, когда данных нет', () => {
    render(
      <DataTable
        data={[]}
        columns={columns}
        getRowKey={(row) => row.id}
        emptyTitle="Параметров нет"
        emptyDescription="Добавьте первый параметр."
      />,
    )
    expect(screen.getByText('Параметров нет')).toBeInTheDocument()
    expect(screen.getByText('Добавьте первый параметр.')).toBeInTheDocument()
  })

  it('фильтрует строки по поиску', async () => {
    const user = userEvent.setup()
    render(
      <DataTable
        data={rows}
        columns={columns}
        getRowKey={(row) => row.id}
        searchValue={(row) => `${row.code} ${row.name}`}
      />,
    )
    expect(screen.getByText('Дальность видимости')).toBeInTheDocument()
    expect(screen.getByText('Скорость ветра')).toBeInTheDocument()

    await user.type(screen.getByLabelText('Поиск по таблице'), 'ветра')

    expect(screen.queryByText('Дальность видимости')).not.toBeInTheDocument()
    expect(screen.getByText('Скорость ветра')).toBeInTheDocument()

    await user.clear(screen.getByLabelText('Поиск по таблице'))
    await user.type(screen.getByLabelText('Поиск по таблице'), 'несуществующее')
    expect(screen.getByText('Ничего не найдено')).toBeInTheDocument()
  })

  it('сортирует строки по клику на заголовок', async () => {
    const user = userEvent.setup()
    render(
      <DataTable data={rows} columns={columns} getRowKey={(row) => row.id} />,
    )
    await user.click(screen.getByRole('button', { name: /Название/ }))
    const cells = screen.getAllByRole('row').slice(1).map((row) => row.textContent ?? '')
    expect(cells[0]).toContain('Дальность видимости')
    expect(cells[1]).toContain('Скорость ветра')
  })

  it('переключает страницы и изменяет число строк на странице', async () => {
    const user = userEvent.setup()
    const manyRows: Row[] = Array.from({ length: 5 }, (_, index) => ({
      id: index + 1,
      code: `R-${index + 1}`,
      name: `Правило ${index + 1}`,
    }))
    render(
      <DataTable
        data={manyRows}
        columns={columns}
        getRowKey={(row) => row.id}
        pageSize={2}
      />,
    )

    expect(screen.getByText('Правило 2')).toBeInTheDocument()
    expect(screen.queryByText('Правило 3')).not.toBeInTheDocument()
    expect(screen.getByText('Показано 1–2 из 5')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Вперёд' }))
    expect(screen.getByText('Правило 3')).toBeInTheDocument()
    expect(screen.queryByText('Правило 2')).not.toBeInTheDocument()
    expect(screen.getByText('Страница 2 из 3')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Вперёд' }))
    expect(screen.getByText('Правило 5')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Вперёд' })).toBeDisabled()

    await user.selectOptions(screen.getByLabelText('Строк на странице'), '50')
    expect(screen.getByText('Правило 1')).toBeInTheDocument()
    expect(screen.getByText('Правило 5')).toBeInTheDocument()
    expect(screen.getByText('Страница 1 из 1')).toBeInTheDocument()
  })

  it('ищет по всем строкам, включая другие страницы', async () => {
    const user = userEvent.setup()
    const manyRows: Row[] = Array.from({ length: 5 }, (_, index) => ({
      id: index + 1,
      code: `R-${index + 1}`,
      name: `Правило ${index + 1}`,
    }))
    render(
      <DataTable
        data={manyRows}
        columns={columns}
        getRowKey={(row) => row.id}
        searchValue={(row) => row.name}
        pageSize={2}
      />,
    )

    await user.type(screen.getByLabelText('Поиск по таблице'), 'Правило 5')

    expect(screen.getByText('Правило 5')).toBeInTheDocument()
    expect(screen.queryByText('Правило 1')).not.toBeInTheDocument()
    expect(screen.getByText('Показано 1–1 из 1')).toBeInTheDocument()
  })
})
