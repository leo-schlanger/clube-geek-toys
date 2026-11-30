import { useState, useMemo, useCallback } from 'react'
import { DataTable, type Column, type FilterConfig } from './DataTable'
import { Button } from './ui/button'
import { Badge } from './ui/badge'
import { PLANS, type Member } from '../types'
import { formatCPF, getStatusLabel } from '../lib/utils'
import { api } from '../lib/api-client'
import { toast } from 'sonner'
import { useConfirm } from '../hooks/useConfirm'
import { useIsMobile } from '../hooks/useIsMobile'
import {
  Eye,
  Edit,
  UserX,
  CheckCircle,
  Star,
  Plus,
  Mail,
  MoreHorizontal,
  CheckSquare,
  Power,
  PowerOff,
} from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from './ui/dropdown-menu'
import { formatCivilDate, isExpiryCurrent } from '../lib/club-date'

interface MembersTableProps {
  members: Member[]
  loading?: boolean
  onView: (member: Member) => void
  onEdit: (member: Member) => void
  onDelete: (member: Member) => void
  onActivate: (member: Member) => void
  onCreate: () => void
  onResendEmail?: (member: Member, type: 'verification' | 'welcome' | 'renewal') => void
  onRefetch?: () => void
}

export function MembersTable({
  members,
  loading = false,
  onView,
  onEdit,
  onDelete,
  onActivate,
  onCreate,
  onResendEmail,
  onRefetch,
}: MembersTableProps) {
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [bulkLoading, setBulkLoading] = useState(false)
  const confirm = useConfirm()

  const toggleSelect = useCallback((id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) {
        next.delete(id)
      } else {
        next.add(id)
      }
      return next
    })
  }, [])

  const toggleSelectAll = useCallback(() => {
    setSelectedIds((prev) => {
      if (prev.size === members.length) {
        return new Set()
      }
      return new Set(members.map((m) => m.id))
    })
  }, [members])

  const handleBulkStatusChange = useCallback(
    async (status: 'active' | 'inactive') => {
      const label = status === 'active' ? 'ativar' : 'desativar'
      const ok = await confirm({
        title: `${status === 'active' ? 'Ativar' : 'Desativar'} ${selectedIds.size} membro(s)?`,
        description: `Tem certeza que deseja ${label} os ${selectedIds.size} membros selecionados?`,
        confirmText: status === 'active' ? 'Ativar' : 'Desativar',
        variant: status === 'inactive' ? 'destructive' : 'default',
      })
      if (!ok) return

      setBulkLoading(true)
      let successCount = 0
      let errorCount = 0

      for (const id of selectedIds) {
        const result = await api.patch(`/members/${id}`, { status })
        if (result.error) {
          errorCount++
        } else {
          successCount++
        }
      }

      setBulkLoading(false)
      setSelectedIds(new Set())

      if (errorCount === 0) {
        toast.success(`${successCount} membro(s) ${status === 'active' ? 'ativado(s)' : 'desativado(s)'} com sucesso`)
      } else {
        toast.warning(`${successCount} sucesso, ${errorCount} erro(s)`)
      }

      onRefetch?.()
    },
    [selectedIds, confirm, onRefetch]
  )

  // Table columns configuration
  const columns: Column<Member>[] = useMemo(
    () => [
      {
        key: '_select',
        header: '',
        width: '40px',
        className: 'text-center',
        render: (member) => (
          <input
            type="checkbox"
            checked={selectedIds.has(member.id)}
            onChange={(e) => {
              e.stopPropagation()
              toggleSelect(member.id)
            }}
            onClick={(e) => e.stopPropagation()}
            className="rounded border-border cursor-pointer"
            aria-label={`Selecionar ${member.fullName}`}
          />
        ),
      },
      {
        key: 'fullName',
        header: 'Membro',
        sortable: true,
        render: (member) => (
          <div>
            <p className="font-medium">{member.fullName}</p>
            <p className="text-sm text-muted-foreground">{formatCPF(member.cpf)}</p>
            <p className="text-xs text-muted-foreground">{member.email}</p>
          </div>
        ),
      },
      {
        key: 'plan',
        header: 'Plano',
        sortable: true,
        render: (member) => (
          <Badge variant="club" className="gap-1">
            <Star className="h-4 w-4 shrink-0" />
            {PLANS[member.plan].name}
          </Badge>
        ),
      },
      {
        key: 'status',
        header: 'Status',
        sortable: true,
        render: (member) => (
          <div className="flex items-center gap-2">
            <Badge
              variant={
                member.status === 'active'
                  ? 'success'
                  : member.status === 'pending'
                    ? 'warning'
                    : 'destructive'
              }
            >
              {getStatusLabel(member.status)}
            </Badge>
            {member.status === 'pending' && member.pendingPixPaymentId && (
              <Button
                variant="success"
                size="sm"
                className="h-7 text-xs"
                onClick={(e) => {
                  e.stopPropagation()
                  onActivate(member)
                }}
              >
                <CheckCircle className="h-3.5 w-3.5" />
                Ativar
              </Button>
            )}
          </div>
        ),
      },
      {
        key: 'expiryDate',
        header: 'Validade',
        sortable: true,
        render: (member) => {
          // A signup that never paid has no expiry; new Date(null) printed 31/12/1969.
          if (!member.expiryDate) return <span className="text-muted-foreground">—</span>
          const isExpired = !isExpiryCurrent(member.expiryDate)
          return (
            <span className={isExpired ? 'text-red-700 dark:text-red-400 font-medium' : ''}>
              {formatCivilDate(member.expiryDate)}
            </span>
          )
        },
      },
    ],
    [onActivate, selectedIds, toggleSelect]
  )

  // Filter configuration
  const filters: FilterConfig[] = useMemo(
    () => [
      {
        key: 'status',
        label: 'Status',
        type: 'multiselect',
        options: [
          { value: 'active', label: 'Ativo', color: 'bg-green-500' },
          { value: 'pending', label: 'Pendente', color: 'bg-yellow-500' },
          { value: 'inactive', label: 'Inativo', color: 'bg-gray-500' },
          { value: 'expired', label: 'Expirado', color: 'bg-red-500' },
        ],
      },
      {
        key: 'expiryDate',
        label: 'Validade',
        type: 'daterange',
      },
    ],
    []
  )

  // Row actions
  const isMobile = useIsMobile()
  // On a phone the cards spell the actions out; an icon row alone was a guess.
  const actionSize = isMobile ? 'sm' : 'icon'
  const actionClass = isMobile ? 'h-8 gap-1 px-2 text-xs' : 'h-8 w-8'
  const renderActions = useCallback(
    (member: Member) => (
      <div className="flex items-center justify-end gap-1">
        <Button
          variant="ghost"
          size={actionSize}
          className={actionClass}
          onClick={(e) => {
            e.stopPropagation()
            onView(member)
          }}
          title="Ver detalhes"
          aria-label="Ver detalhes"
        >
          <Eye className="h-4 w-4" />
          {isMobile && 'Ver'}
        </Button>
        <Button
          variant="ghost"
          size={actionSize}
          className={actionClass}
          onClick={(e) => {
            e.stopPropagation()
            onEdit(member)
          }}
          title="Editar"
          aria-label="Editar"
        >
          <Edit className="h-4 w-4" />
          {isMobile && 'Editar'}
        </Button>
        {onResendEmail && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size={actionSize}
                className={actionClass}
                onClick={(e) => e.stopPropagation()}
                title="Enviar email"
                aria-label="Enviar email"
              >
                <Mail className="h-4 w-4" />
                {isMobile && 'E-mail'}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
              <DropdownMenuLabel>Reenviar Email</DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => onResendEmail(member, 'verification')}>
                <Mail className="h-4 w-4" />
                Verificação de Email
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => onResendEmail(member, 'welcome')}>
                <CheckCircle className="h-4 w-4" />
                Boas-vindas
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => onResendEmail(member, 'renewal')}>
                <Star className="h-4 w-4" />
                Lembrete de Renovação
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size={actionSize}
              className={actionClass}
              onClick={(e) => e.stopPropagation()}
              title="Mais ações"
              aria-label="Mais ações"
            >
              <MoreHorizontal className="h-4 w-4" />
              {isMobile && 'Mais'}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
            <DropdownMenuItem
              className="text-red-500 focus:text-red-500"
              onClick={() => onDelete(member)}
            >
              <UserX className="h-4 w-4" />
              Desativar membro
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    ),
    [onView, onEdit, onDelete, onResendEmail, isMobile, actionSize, actionClass]
  )

  // Export data function
  const exportData = useCallback((items: Member[]) => {
    const headers = ['Nome', 'Email', 'CPF', 'Telefone', 'Plano', 'Status', 'Validade']
    const rows = items.map((m) => [
      m.fullName,
      m.email,
      formatCPF(m.cpf),
      m.phone,
      PLANS[m.plan].name,
      getStatusLabel(m.status),
      m.expiryDate ? formatCivilDate(m.expiryDate) : '',
    ])
    return [headers, ...rows]
  }, [])

  // Empty state
  const emptyState = useMemo(
    () => (
      <div className="text-center py-8">
        <div className="mx-auto w-16 h-16 bg-muted rounded-full flex items-center justify-center mb-4">
          <Plus className="h-8 w-8 text-muted-foreground" />
        </div>
        <p className="font-medium text-muted-foreground mb-2">Nenhum membro encontrado</p>
        <p className="text-sm text-muted-foreground mb-4">
          Cadastre o primeiro membro para começar
        </p>
        <Button onClick={onCreate}>
          <Plus className="h-4 w-4" />
          Cadastrar Membro
        </Button>
      </div>
    ),
    [onCreate]
  )

  return (
    <div className="space-y-4">
      {/* Header with create button */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold">Membros</h2>
          <p className="text-sm text-muted-foreground">
            Gerencie os membros do clube
          </p>
        </div>
        <Button onClick={onCreate}>
          <Plus className="h-4 w-4" />
          Novo Membro
        </Button>
      </div>

      {/* Select all + Bulk actions bar */}
      {members.length > 0 && (
        <div className="flex items-center gap-3">
          <label className="flex items-center gap-2 text-sm cursor-pointer select-none">
            <input
              type="checkbox"
              checked={selectedIds.size === members.length && members.length > 0}
              ref={(el) => {
                if (el) el.indeterminate = selectedIds.size > 0 && selectedIds.size < members.length
              }}
              onChange={toggleSelectAll}
              className="rounded border-border cursor-pointer"
              aria-label="Selecionar todos"
            />
            Selecionar todos
          </label>

          {selectedIds.size > 0 && (
            <div className="flex items-center gap-2 ml-auto px-4 py-2 bg-muted/60 border rounded-lg animate-in fade-in slide-in-from-bottom-2">
              <span className="text-sm font-medium flex items-center gap-1.5">
                <CheckSquare className="h-4 w-4" />
                {selectedIds.size} selecionado(s)
              </span>
              <div className="h-4 w-px bg-border mx-1" />
              <Button
                size="sm"
                variant="outline"
                disabled={bulkLoading}
                onClick={() => handleBulkStatusChange('active')}
                className="gap-1.5"
              >
                <Power className="h-3.5 w-3.5" />
                Ativar
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={bulkLoading}
                onClick={() => handleBulkStatusChange('inactive')}
                className="gap-1.5"
              >
                <PowerOff className="h-3.5 w-3.5" />
                Desativar
              </Button>
            </div>
          )}
        </div>
      )}

      {/* Data table */}
      <DataTable
        data={members}
        columns={columns}
        keyExtractor={(m) => m.id}
        filters={filters}
        searchPlaceholder="Buscar por nome, CPF ou email..."
        searchKeys={['fullName', 'cpf', 'email']}
        onRowClick={onView}
        actions={renderActions}
        emptyState={emptyState}
        loading={loading}
        exportFilename="membros"
        exportData={exportData}
      />
    </div>
  )
}
