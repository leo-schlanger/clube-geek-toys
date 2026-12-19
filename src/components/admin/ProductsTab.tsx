import { useState, useEffect, useLayoutEffect, useCallback, useRef } from 'react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card'
import { Button } from '../ui/button'
import { Badge } from '../ui/badge'
import { Input } from '../ui/input'
import { Loading } from '../ui/loading'
import { ProductModal } from './ProductModal'
import type { Product, Category } from '../../types'
import {
  adminListProducts,
  bulkSetProductCategories,
  bulkSetProductsActive,
  deleteProduct,
  deleteProductPermanently,
  duplicateProduct,
  listCategories,
  getProductForEdit,
} from '../../lib/products'
import { formatCurrency } from '../../lib/utils'
import { ApiError, errorMessage } from '../../lib/api-client'
import { reportAdminError } from '../../lib/admin-errors'
import { toast } from 'sonner'
import { Plus, Search, Package, Pencil, Trash2, Star, ImageOff, Copy, FolderTree, Eye, EyeOff } from 'lucide-react'
import { parseProductSort, ADMIN_CATALOG_PAGE_SIZE, type ProductSort } from '../../lib/product-sort'
import { ProductSortSelect } from '../store/ProductSortSelect'
import { Pagination } from '../ui/pagination'
import { useDebounce } from '../../hooks/useDebounce'
import { useIsMobile } from '../../hooks/useIsMobile'

type ModalState = { mode: 'create' | 'edit'; product: Product | null } | null

type CatalogStatus = 'all' | 'active' | 'inactive'

/** Same cap as the bulk routes (`productIds` max 200 in product.routes.ts). */
const MAX_BULK_PRODUCTS = 200
const BULK_LIMIT_MESSAGE = `Máximo de ${MAX_BULK_PRODUCTS} produtos por vez. Desmarque alguns e tente de novo.`

const CATALOG_STATUS: { id: CatalogStatus; label: string }[] = [
  { id: 'all', label: 'Todos' },
  { id: 'active', label: 'Ativos' },
  { id: 'inactive', label: 'Inativos' },
]

export function ProductsTab() {
  const isMobile = useIsMobile()
  const [products, setProducts] = useState<Product[]>([])
  const [total, setTotal] = useState(0)
  const [categories, setCategories] = useState<Category[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [sort, setSort] = useState<ProductSort>('name')
  const [statusFilter, setStatusFilter] = useState<CatalogStatus>('all')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(ADMIN_CATALOG_PAGE_SIZE)
  const [missingPhotoCount, setMissingPhotoCount] = useState(0)
  const [modal, setModal] = useState<ModalState>(null)
  /** Ids ticked for a bulk action, kept as a Set to stay O(1) per row. */
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [bulkCategory, setBulkCategory] = useState('')
  const [bulkMode, setBulkMode] = useState<'replace' | 'add' | 'remove'>('replace')
  const [bulkSaving, setBulkSaving] = useState(false)
  const debouncedSearch = useDebounce(search, 300)
  // A spinner in place of the list collapses the page and the browser jumps
  // to the top. Search, sort, page and the status filter may do that.
  // Save, create, deactivate, delete and bulk keep the list and this offset.
  const restoreScrollY = useRef<number | null>(null)
  // Page turns keep the ticks: the same catalogue, another slice. Search,
  // sort, status and page size change which products the list is, so those
  // drop the selection. A tick must not ride into a different query.
  const catalogQuery = `${sort}\0${debouncedSearch}\0${pageSize}\0${statusFilter}`
  const catalogQueryRef = useRef(catalogQuery)

  // After the list redraws, so a saved offset wins over a jump to the top.
  useLayoutEffect(() => {
    if (restoreScrollY.current == null) return
    const y = restoreScrollY.current
    restoreScrollY.current = null
    if (y > 0) window.scrollTo(0, y)
  })

  useEffect(() => {
    if (catalogQueryRef.current === catalogQuery) return
    catalogQueryRef.current = catalogQuery
    // eslint-disable-next-line react-hooks/set-state-in-effect -- drop ticks when the catalogue query changes
    setSelected(new Set())
  }, [catalogQuery])

  const fetchProducts = useCallback(async (opts?: { keepPlace?: boolean; clearSelection?: boolean }) => {
    const place = opts?.keepPlace ? window.scrollY : null
    if (!opts?.keepPlace) setLoading(true)
    try {
      const [productsResult, cats] = await Promise.all([
        adminListProducts({
          sort,
          search: debouncedSearch.trim() || undefined,
          page,
          limit: pageSize,
          stats: true,
          status: statusFilter === 'all' ? undefined : statusFilter,
        }),
        listCategories(),
      ])
      setProducts(productsResult.products)
      setTotal(productsResult.total)
      // After the rows are in, so a same-array reload still paints and the
      // saved scroll offset is applied. A new Set is a new state value.
      if (opts?.clearSelection) setSelected(new Set())
      if (productsResult.missingPhotoCount != null) {
        setMissingPhotoCount(productsResult.missingPhotoCount)
      }
      setCategories(cats)
    } catch (error) {
      reportAdminError('product.list', error)
      toast.error(errorMessage(error, 'Erro ao carregar produtos'))
    }
    setLoading(false)
    if (place != null) restoreScrollY.current = place
  }, [sort, debouncedSearch, page, pageSize, statusFilter])

  const fetchCategories = useCallback(async () => {
    try {
      setCategories(await listCategories())
    } catch (error) {
      reportAdminError('category.list', error)
    }
  }, [])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- data fetch on mount/filter change
    fetchProducts()
  }, [fetchProducts])

  const handleDelete = useCallback(
    async (product: Product) => {
      if (
        !window.confirm(
          `Desativar o produto "${product.name}"? Ele some da loja mas continua nesta lista (para tirar da lista, use Excluir depois).`
        )
      )
        return
      try {
        await deleteProduct(product.id)
        toast.success('Produto desativado: saiu da loja. Para tirar da lista, use Excluir.')
        setSelected((current) => {
          if (!current.has(product.id)) return current
          const next = new Set(current)
          next.delete(product.id)
          return next
        })
        fetchProducts({ keepPlace: true })
      } catch (error) {
        reportAdminError('product.deactivate', error)
        toast.error(errorMessage(error, 'Erro ao desativar produto'))
      }
    },
    [fetchProducts]
  )

  // "Desativar" only hides the product, so it stayed in this list and an
  // accidental duplicate looked impossible to remove. Inactive rows get a real
  // delete; the API refuses (with the reason) one that was already sold.
  const handlePermanentDelete = useCallback(
    async (product: Product) => {
      if (
        !window.confirm(
          `Excluir de vez o produto "${product.name}"? Ele sai da lista e não dá para desfazer.`
        )
      )
        return
      try {
        await deleteProductPermanently(product.id)
        toast.success('Produto excluído')
        setSelected((current) => {
          if (!current.has(product.id)) return current
          const next = new Set(current)
          next.delete(product.id)
          return next
        })
        fetchProducts({ keepPlace: true })
      } catch (error) {
        // A 409 is the expected refusal (active, sold, customer content): the
        // toast already tells why, so it is not an error to file.
        if (!(error instanceof ApiError && error.status === 409)) {
          reportAdminError('product.delete', error)
        }
        toast.error(errorMessage(error, 'Erro ao excluir produto'))
      }
    },
    [fetchProducts]
  )

  // Never fall back to the list row. It is the lean projection — no images,
  // variants or videos — and saving from that modal wrote the gaps back over
  // the real product.
  const openEdit = useCallback(async (product: Product) => {
    try {
      const full = await getProductForEdit(product.id)
      if (!full) {
        toast.error('Não foi possível carregar o produto completo.')
        return
      }
      setModal({ mode: 'edit', product: full })
    } catch (err) {
      reportAdminError('product.load_for_edit', err)
      toast.error(errorMessage(err, 'Não foi possível carregar o produto. Tente de novo.'))
    }
  }, [])

  const handleDuplicate = useCallback(async (product: Product) => {
    try {
      const clone = await duplicateProduct(product.id)
      // Opens the clone in edit mode: the flow is swap name and photo, then save.
      toast.success('Cópia criada (inativa) — ajuste nome e fotos')
      setModal({ mode: 'edit', product: clone })
    } catch (error) {
      reportAdminError('product.duplicate', error)
      toast.error(errorMessage(error, 'Erro ao duplicar produto'))
    }
  }, [])

  function toggleRow(id: string) {
    setSelected((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const allSelected = products.length > 0 && products.every((p) => selected.has(p.id))
  const selectedOnPage = products.filter((p) => selected.has(p.id)).length
  const selectedOffPage = selected.size - selectedOnPage
  const overBulkLimit = selected.size > MAX_BULK_PRODUCTS

  function toggleAll() {
    setSelected((current) => {
      const next = new Set(current)
      if (allSelected) {
        for (const product of products) next.delete(product.id)
      } else {
        for (const product of products) next.add(product.id)
      }
      return next
    })
  }

  const handleBulkCategory = useCallback(async () => {
    if (!bulkCategory || selected.size === 0) return
    if (selected.size > MAX_BULK_PRODUCTS) {
      toast.error(BULK_LIMIT_MESSAGE)
      return
    }
    const categoryName = categories.find((c) => c.id === bulkCategory)?.name ?? 'a categoria'
    const verb =
      bulkMode === 'replace'
        ? `mover para "${categoryName}"`
        : bulkMode === 'add'
          ? `adicionar em "${categoryName}"`
          : `tirar de "${categoryName}"`
    if (!window.confirm(`${verb} ${selected.size} produto(s)?`)) return

    setBulkSaving(true)
    try {
      const updated = await bulkSetProductCategories([...selected], [bulkCategory], bulkMode)
      toast.success(`${updated} produto(s) atualizados`)
      setBulkCategory('')
      fetchProducts({ keepPlace: true, clearSelection: true })
    } catch (error) {
      reportAdminError('product.bulk_categories', error)
      toast.error(errorMessage(error, 'Erro ao atualizar categorias'))
    }
    setBulkSaving(false)
  }, [bulkCategory, bulkMode, categories, fetchProducts, selected])

  // Off is the same soft delete as the row's "Desativar"; on leaves out the
  // products without a price, as the modal does, and says how many.
  const handleBulkActive = useCallback(
    async (active: boolean) => {
      if (selected.size === 0) return
      if (selected.size > MAX_BULK_PRODUCTS) {
        toast.error(BULK_LIMIT_MESSAGE)
        return
      }
      const n = selected.size
      const question = active
        ? `Ativar ${n} produto(s)? Eles voltam a aparecer na loja.`
        : `Desativar ${n} produto(s)? Eles somem da loja mas continuam nesta lista (não é excluir).`
      if (!window.confirm(question)) return

      setBulkSaving(true)
      try {
        const { updated, noPrice } = await bulkSetProductsActive([...selected], active)
        const unchanged = n - updated - noPrice
        const parts = [
          active ? `${updated} produto(s) ativado(s)` : `${updated} produto(s) desativado(s)`,
        ]
        if (unchanged > 0) parts.push(`${unchanged} já estava(m) ${active ? 'ativo(s)' : 'inativo(s)'}`)
        if (noPrice > 0) {
          parts.push(`${noPrice} sem preço ficou(aram) inativo(s): edite e ponha o preço`)
          toast.warning(parts.join('. '))
        } else {
          toast.success(parts.join('. '))
        }
        fetchProducts({ keepPlace: true, clearSelection: true })
      } catch (error) {
        reportAdminError(active ? 'product.bulk_activate' : 'product.bulk_deactivate', error)
        toast.error(errorMessage(error, active ? 'Erro ao ativar produtos' : 'Erro ao desativar produtos'))
      }
      setBulkSaving(false)
    },
    [fetchProducts, selected]
  )

  const term = search.trim()
  const totalPages = Math.max(1, Math.ceil(total / pageSize))

  // Rows can leave the current query (activated under "Inativos", deleted):
  // a page past the end would show "Nenhum produto" with products still on
  // the pages before it.
  useEffect(() => {
    if (!loading && page > totalPages) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- step back when the last page empties
      setPage(totalPages)
    }
  }, [loading, page, totalPages])

  // Empty state and pagination, shared by the cards and the table.
  const productsFooter = () => (
    <>
      {products.length === 0 && (
        <div className="text-center py-12">
          <Package className="h-12 w-12 mx-auto text-muted-foreground mb-4" />
          <p className="text-muted-foreground font-medium">
            {term
              ? 'Nenhum produto encontrado'
              : statusFilter === 'inactive'
                ? 'Nenhum produto inativo'
                : statusFilter === 'active'
                  ? 'Nenhum produto ativo'
                  : 'Nenhum produto cadastrado'}
          </p>
          <p className="text-xs text-muted-foreground mt-1">
            {term
              ? 'Tente ajustar a busca'
              : statusFilter === 'all'
                ? 'Clique em "Novo Produto" para adicionar o primeiro item'
                : 'Troque o filtro para ver os outros'}
          </p>
        </div>
      )}

      {total > 0 && (
        <Pagination
          currentPage={page}
          totalPages={totalPages}
          totalItems={total}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={(size) => {
            setPageSize(size)
            setPage(1)
          }}
          pageSizeOptions={[10, 25, 50, 100]}
        />
      )}
    </>
  )

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <CardTitle>Produtos</CardTitle>
            <CardDescription>
              Gerencie o catálogo da loja
              {missingPhotoCount > 0 && (
                <span className="mt-1 block text-amber-700 dark:text-amber-400 font-medium">
                  {missingPhotoCount} produto(s) ativo(s) sem foto — edite e envie as imagens.
                </span>
              )}
            </CardDescription>
          </div>
          <Button onClick={() => setModal({ mode: 'create', product: null })}>
            <Plus className="h-4 w-4" />
            Novo Produto
          </Button>
        </div>

        <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
          <div className="relative min-w-0 flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Buscar por nome, SKU ou categoria..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value)
                setPage(1)
              }}
              className="pl-10"
            />
          </div>
          <ProductSortSelect
            id="admin-product-sort"
            value={sort}
            onChange={(next) => {
              setSort(parseProductSort(next))
              setPage(1)
            }}
          />
          <div className="flex flex-wrap gap-1" role="group" aria-label="Mostrar produtos">
            {CATALOG_STATUS.map((item) => (
              <Button
                key={item.id}
                type="button"
                size="sm"
                variant={statusFilter === item.id ? 'default' : 'outline'}
                aria-pressed={statusFilter === item.id}
                onClick={() => {
                  setStatusFilter(item.id)
                  setPage(1)
                }}
              >
                {item.label}
              </Button>
            ))}
          </div>
        </div>

        {/* Bulk action bar — only with a selection, so it does not compete
            with search in normal panel use. */}
        {selected.size > 0 && (
          // Wraps instead of a fixed row: next to the sidebar the content is
          // narrow from 640 to ~1180 px and a single row ran off the page.
          <div className="mt-3 flex flex-col gap-3 rounded-lg border border-primary/40 bg-primary/5 p-3 sm:flex-row sm:flex-wrap sm:items-center">
            <span className="flex min-w-0 flex-col gap-0.5 text-sm font-medium">
              <span className="flex items-center gap-2">
                <FolderTree className="h-4 w-4 text-primary" />
                {selected.size} selecionado(s)
              </span>
              {selectedOffPage > 0 && (
                <span className="text-xs font-normal text-muted-foreground">
                  {selectedOffPage === 1
                    ? '1 de outra página. A ação vale para todos.'
                    : `${selectedOffPage} de outras páginas. A ação vale para todos.`}
                </span>
              )}
              {overBulkLimit && (
                <span role="alert" className="text-xs font-medium text-red-700 dark:text-red-400">
                  Máximo de {MAX_BULK_PRODUCTS} por vez: desmarque {selected.size - MAX_BULK_PRODUCTS}.
                </span>
              )}
            </span>
            <div className="flex min-w-0 flex-col gap-2 sm:flex-1 sm:basis-80 sm:flex-row sm:flex-wrap sm:items-center">
              <select
                aria-label="Ação na categoria"
                value={bulkMode}
                onChange={(e) => setBulkMode(e.target.value as 'replace' | 'add' | 'remove')}
                className="h-9 min-w-0 max-w-full rounded-md border bg-background px-2 text-sm"
              >
                <option value="replace">Mover para</option>
                <option value="add">Adicionar em</option>
                <option value="remove">Tirar de</option>
              </select>
              <select
                aria-label="Categoria"
                value={bulkCategory}
                onChange={(e) => setBulkCategory(e.target.value)}
                className="h-9 min-w-0 max-w-full rounded-md border bg-background px-2 text-sm sm:min-w-32 sm:flex-1"
              >
                <option value="">Escolha a categoria…</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <Button size="sm" onClick={handleBulkCategory} disabled={!bulkCategory || bulkSaving || overBulkLimit}>
                {bulkSaving ? 'Aplicando…' : 'Aplicar'}
              </Button>
            </div>
            <div
              className="grid min-w-0 grid-cols-3 gap-2 border-t border-primary/20 pt-3 sm:flex sm:flex-wrap sm:border-t-0 sm:pt-0"
              role="group"
              aria-label="Ativar ou desativar os selecionados"
            >
              <Button
                size="sm"
                variant="outline"
                className="min-w-0 gap-1"
                onClick={() => handleBulkActive(true)}
                disabled={bulkSaving || overBulkLimit}
              >
                <Eye className="h-4 w-4" />
                Ativar
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="min-w-0 gap-1"
                onClick={() => handleBulkActive(false)}
                disabled={bulkSaving || overBulkLimit}
              >
                <EyeOff className="h-4 w-4" />
                Desativar
              </Button>
              <Button size="sm" variant="ghost" className="min-w-0" onClick={() => setSelected(new Set())}>
                Limpar
              </Button>
            </div>
          </div>
        )}
      </CardHeader>

      <CardContent>
        {loading ? (
          <div className="flex justify-center py-12">
            <Loading />
          </div>
        ) : isMobile ? (
          // Phone: the table put price, stock, status and every action past
          // the right edge, behind a sideways scroll nobody tries.
          <div className="space-y-3">
            {products.map((product) => {
              const hasPhoto = Boolean(product.images?.[0])
              return (
                <div
                  key={product.id}
                  className={`rounded-lg border border-border p-3 ${!product.active ? 'opacity-60' : ''} ${
                    product.active && !hasPhoto ? 'border-amber-500/50 bg-amber-500/5' : ''
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <input
                      type="checkbox"
                      aria-label={`Selecionar ${product.name}`}
                      checked={selected.has(product.id)}
                      onChange={() => toggleRow(product.id)}
                      className="mt-4 h-5 w-5 shrink-0 accent-primary"
                    />
                    <button
                      type="button"
                      onClick={() => openEdit(product)}
                      className="flex min-w-0 flex-1 items-start gap-3 text-left"
                    >
                      <div
                        className={`flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-lg border bg-muted ${
                          hasPhoto ? 'border-border' : 'border-amber-500/50'
                        }`}
                      >
                        {hasPhoto ? (
                          <img src={product.images[0]} alt="" className="h-full w-full object-cover" />
                        ) : (
                          <ImageOff className="h-5 w-5 text-amber-700 dark:text-amber-600" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="flex items-center gap-1 font-medium leading-snug">
                          {product.featured && <Star className="h-3.5 w-3.5 shrink-0 text-yellow-700 dark:text-yellow-500" />}
                          <span className="line-clamp-2">{product.name}</span>
                        </p>
                        <p className="mt-0.5 text-sm font-semibold">{formatCurrency(product.price)}</p>
                        <div className="mt-1 flex flex-wrap gap-1">
                          <Badge variant={product.stock > 0 ? 'secondary' : 'destructive'}>
                            {product.stock > 0 ? `${product.stock} un.` : 'Esgotado'}
                          </Badge>
                          <Badge variant={product.active ? 'success' : 'outline'}>
                            {product.active ? 'Ativo' : 'Inativo'}
                          </Badge>
                          {product.active && !hasPhoto && (
                            <Badge variant="outline" className="border-amber-500/50 text-amber-700 dark:text-amber-400">
                              Sem foto
                            </Badge>
                          )}
                        </div>
                      </div>
                    </button>
                  </div>
                  {/* Even grid: three flex buttons pushed "Desativar" past the
                      card's edge at 390px. */}
                  <div className="mt-3 grid grid-cols-3 gap-2">
                    <Button size="sm" className="h-9 w-full gap-1 px-1 text-xs" onClick={() => openEdit(product)}>
                      <Pencil className="h-4 w-4" />
                      Editar
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-9 w-full gap-1 px-1 text-xs"
                      onClick={() => handleDuplicate(product)}
                    >
                      <Copy className="h-4 w-4" />
                      Duplicar
                    </Button>
                    {product.active ? (
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-9 w-full gap-1 px-1 text-xs"
                        onClick={() => handleDelete(product)}
                      >
                        <EyeOff className="h-4 w-4" />
                        Desativar
                      </Button>
                    ) : (
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-9 w-full gap-1 px-1 text-xs text-red-600"
                        onClick={() => handlePermanentDelete(product)}
                      >
                        <Trash2 className="h-4 w-4" />
                        Excluir
                      </Button>
                    )}
                  </div>
                </div>
              )
            })}
            {productsFooter()}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b bg-muted/50">
                  <th className="w-10 py-3 pl-4">
                    <input
                      type="checkbox"
                      aria-label="Selecionar todos os produtos desta página"
                      checked={allSelected}
                      onChange={toggleAll}
                      className="h-4 w-4 cursor-pointer accent-primary"
                    />
                  </th>
                  <th className="text-left py-3 px-4 font-medium text-sm">Produto</th>
                  <th className="text-left py-3 px-4 font-medium text-sm">Categoria</th>
                  <th className="text-left py-3 px-4 font-medium text-sm">Preço</th>
                  <th className="text-left py-3 px-4 font-medium text-sm">Estoque</th>
                  <th className="text-left py-3 px-4 font-medium text-sm">Status</th>
                  <th className="text-right py-3 px-4 font-medium text-sm">Ações</th>
                </tr>
              </thead>
              <tbody>
                {products.map((product) => {
                  const hasPhoto = Boolean(product.images?.[0])
                  return (
                  <tr
                    key={product.id}
                    className={`border-b hover:bg-muted/50 transition-colors ${!product.active ? 'opacity-50' : ''} ${product.active && !hasPhoto ? 'bg-amber-500/5' : ''}`}
                  >
                    <td className="py-4 pl-4">
                      <input
                        type="checkbox"
                        aria-label={`Selecionar ${product.name}`}
                        checked={selected.has(product.id)}
                        onChange={() => toggleRow(product.id)}
                        className="h-4 w-4 cursor-pointer accent-primary"
                      />
                    </td>
                    <td className="max-w-[18rem] py-4 px-3 xl:max-w-sm">
                      <div className="flex items-center gap-3">
                        <div
                          className={`h-12 w-12 rounded-lg overflow-hidden border bg-muted flex items-center justify-center shrink-0 ${
                            hasPhoto ? 'border-border' : 'border-amber-500/50'
                          }`}
                        >
                          {hasPhoto ? (
                            <img src={product.images[0]} alt="" className="h-full w-full object-cover" />
                          ) : (
                            <ImageOff className="h-5 w-5 text-amber-700 dark:text-amber-600" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="font-medium line-clamp-2" title={product.name}>
                            {product.featured && <Star className="mr-1 inline h-3.5 w-3.5 align-[-2px] text-yellow-700 dark:text-yellow-500" />}
                            {product.name}
                          </p>
                          {product.sku && (
                            <p className="text-xs text-muted-foreground font-mono">{product.sku}</p>
                          )}
                          {product.active && !hasPhoto && (
                            <p className="text-xs font-medium text-amber-700 dark:text-amber-400">
                              Sem foto — clique em editar para enviar
                            </p>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="max-w-[10rem] py-4 px-3 text-sm text-muted-foreground">
                      <span className="line-clamp-2">
                      {product.categoryNames?.length
                        ? product.categoryNames.join(', ')
                        : product.categoryName || '—'}
                      </span>
                    </td>
                    <td className="py-4 px-4">
                      <div className="flex flex-col">
                        <span className="font-medium">{formatCurrency(product.price)}</span>
                        {product.compareAtPrice != null && product.compareAtPrice > product.price && (
                          <span className="text-xs text-muted-foreground line-through">
                            {formatCurrency(product.compareAtPrice)}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-4 px-4">
                      <Badge variant={product.stock > 0 ? 'secondary' : 'destructive'}>
                        {product.stock > 0 ? `${product.stock} un.` : 'Esgotado'}
                      </Badge>
                    </td>
                    <td className="py-4 px-4">
                      <div className="flex flex-wrap gap-1">
                        <Badge variant={product.active ? 'success' : 'outline'}>
                          {product.active ? 'Ativo' : 'Inativo'}
                        </Badge>
                        {product.active && !hasPhoto && (
                          <Badge variant="outline" className="border-amber-500/50 text-amber-700 dark:text-amber-400">
                            Sem foto
                          </Badge>
                        )}
                      </div>
                    </td>
                    <td className="py-4 px-4 text-right">
                      <div className="flex items-center justify-end gap-2">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => openEdit(product)}
                          className="h-8 w-8 p-0"
                          title="Editar produto"
                          aria-label="Editar produto"
                        >
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => handleDuplicate(product)}
                          className="h-8 w-8 p-0"
                          title="Duplicar produto (mesmas medidas, peso e variações)"
                          aria-label="Duplicar produto"
                        >
                          <Copy className="h-4 w-4" />
                        </Button>
                        {product.active ? (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleDelete(product)}
                            className="h-8 w-8 p-0"
                            title="Desativar produto (some da loja, continua aqui)"
                            aria-label="Desativar produto"
                          >
                            <EyeOff className="h-4 w-4" />
                          </Button>
                        ) : (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handlePermanentDelete(product)}
                            className="text-red-500 hover:text-red-600 hover:bg-red-500/10 h-8 w-8 p-0"
                            title="Excluir produto de vez"
                            aria-label="Excluir produto"
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                  )
                })}
              </tbody>
            </table>

            {productsFooter()}
          </div>
        )}
      </CardContent>

      {modal && (
        <ProductModal
          mode={modal.mode}
          product={modal.product}
          categories={categories}
          onClose={() => setModal(null)}
          onSuccess={() => {
            setModal(null)
            fetchProducts({ keepPlace: true })
          }}
          onCategoriesChange={fetchCategories}
          onImagesChange={(id, images) => {
            setProducts((prev) => prev.map((p) => (p.id === id ? { ...p, images } : p)))
          }}
        />
      )}
    </Card>
  )
}
