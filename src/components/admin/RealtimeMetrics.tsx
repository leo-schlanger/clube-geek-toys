import { useEffect, useState } from 'react'
import { useRealtimeStats, type StatsTrend } from '../../hooks/useRealtimeStats'
import { Card, CardContent } from '../ui/card'
import { Badge } from '../ui/badge'
import { Loading } from '../ui/loading'
import { formatCurrency } from '../../lib/utils'
import { api } from '../../lib/api-client'
import {
  Users,
  UserCheck,
  UserX,
  Clock,
  DollarSign,
  TrendingUp,
  TrendingDown,
  Minus,
  Activity,
  RefreshCw,
  Calendar,
  Zap,
  HeartPulse,
} from 'lucide-react'

interface TrendIndicatorProps {
  trend: StatsTrend
  label?: string
}

function TrendIndicator({ trend, label }: TrendIndicatorProps) {
  if (trend.direction === 'stable') {
    return (
      <span className="flex items-center gap-1 text-xs text-muted-foreground">
        <Minus className="h-3 w-3" />
        {label || 'Estável'}
      </span>
    )
  }

  const isUp = trend.direction === 'up'
  const Icon = isUp ? TrendingUp : TrendingDown
  const colorClass = isUp ? 'text-green-700 dark:text-green-500' : 'text-red-500'

  return (
    <span className={`flex items-center gap-1 text-xs ${colorClass}`}>
      <Icon className="h-3 w-3" />
      {trend.percentage > 0 && `${trend.percentage}%`}
      {label && ` ${label}`}
    </span>
  )
}

interface StatCardProps {
  title: string
  value: string | number
  subtitle?: string
  icon: React.ReactNode
  trend?: StatsTrend
  trendLabel?: string
  colorClass?: string
  highlight?: boolean
}

function StatCard({
  title,
  value,
  subtitle,
  icon,
  trend,
  trendLabel,
  colorClass = 'text-primary',
  highlight = false,
}: StatCardProps) {
  return (
    <Card className={`transition-all duration-300 hover:shadow-lg ${highlight ? 'ring-2 ring-primary/20' : ''}`}>
      <CardContent className="p-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 space-y-1">
            <p className="text-sm text-muted-foreground">{title}</p>
            <p className={`text-xl font-bold sm:text-2xl ${colorClass}`}>{value}</p>
            {subtitle && (
              <p className="text-xs text-muted-foreground">{subtitle}</p>
            )}
            {trend && <TrendIndicator trend={trend} label={trendLabel} />}
          </div>
          <div className={`shrink-0 p-2 rounded-lg bg-muted ${colorClass}`}>
            {icon}
          </div>
        </div>
      </CardContent>
    </Card>
  )
}

function useSystemHealth() {
  const [health, setHealth] = useState<{ ok: boolean; checkedAt: Date | null }>({
    ok: false,
    checkedAt: null,
  })

  useEffect(() => {
    let cancelled = false
    const check = async () => {
      try {
        const res = await api.get<{ status: string }>('/health')
        if (!cancelled) setHealth({ ok: res.data?.status === 'ok', checkedAt: new Date() })
      } catch {
        if (!cancelled) setHealth({ ok: false, checkedAt: new Date() })
      }
    }
    check()
    const id = setInterval(check, 60_000)
    return () => { cancelled = true; clearInterval(id) }
  }, [])

  return health
}

export function RealtimeMetrics() {
  const { stats, trends, loading, error, lastUpdate } = useRealtimeStats()
  const health = useSystemHealth()

  if (loading) {
    return (
      <Card>
        <CardContent className="p-8">
          <Loading size="lg" text="Carregando métricas em tempo real..." />
        </CardContent>
      </Card>
    )
  }

  if (error) {
    return (
      <Card className="border-destructive">
        <CardContent className="p-6 text-center">
          <p className="text-destructive">{error}</p>
        </CardContent>
      </Card>
    )
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-bold flex items-center gap-2">
            <Activity className="h-5 w-5 shrink-0 text-primary" />
            Métricas em Tempo Real
          </h2>
          <p className="text-sm text-muted-foreground">
            Atualização automática quando os dados mudam
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="outline" className="gap-1">
            <Zap className="h-3 w-3 text-green-700 dark:text-green-500" />
            Live
          </Badge>
          {lastUpdate && (
            <span className="text-xs text-muted-foreground flex items-center gap-1">
              <RefreshCw className="h-3 w-3" />
              {lastUpdate.toLocaleTimeString('pt-BR')}
            </span>
          )}
        </div>
      </div>

      {/* Main Stats Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          title="Total de Membros"
          value={stats.totalMembers}
          icon={<Users className="h-5 w-5" />}
          trend={trends.totalMembers}
          colorClass="text-blue-500"
        />
        <StatCard
          title="Membros Ativos"
          value={stats.activeMembers}
          subtitle={`${Math.round((stats.activeMembers / Math.max(stats.totalMembers, 1)) * 100)}% do total`}
          icon={<UserCheck className="h-5 w-5" />}
          trend={trends.activeMembers}
          colorClass="text-green-700 dark:text-green-500"
        />
        {/* Loja + clube + ingressos. It once showed the club alone, under a
            "projeção" label, and read close to zero in a month of shop sales. */}
        <StatCard
          title="Receita do Mês"
          value={formatCurrency(stats.monthlyRevenue)}
          subtitle="Loja, clube e ingressos"
          icon={<DollarSign className="h-5 w-5" />}
          colorClass="text-emerald-700 dark:text-emerald-500"
        />
        <StatCard
          title="Receita Hoje"
          value={formatCurrency(stats.todayRevenue)}
          subtitle={`Ontem: ${formatCurrency(stats.yesterdayRevenue)}`}
          icon={<DollarSign className="h-5 w-5" />}
          colorClass="text-emerald-700 dark:text-emerald-500"
          highlight={stats.todayRevenue > 0}
        />
      </div>

      {/* Secondary Stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          title="Cadastros sem pagamento"
          value={stats.pendingMembers}
          subtitle={stats.pendingMembers > 0 ? 'Preencheram e ainda não pagaram' : 'Nenhum pendente'}
          icon={<Clock className="h-5 w-5" />}
          colorClass="text-yellow-700 dark:text-yellow-500"
          highlight={stats.pendingMembers > 0}
        />
        <StatCard
          title="Membros Expirados"
          value={stats.expiredMembers}
          subtitle={stats.expiredMembers > 0 ? 'Precisam renovar' : 'Todos em dia'}
          icon={<UserX className="h-5 w-5" />}
          colorClass="text-red-500"
        />
        <StatCard
          title="Novos Hoje"
          value={stats.newMembersToday}
          subtitle={`${stats.newMembersThisWeek} nesta semana`}
          icon={<Calendar className="h-5 w-5" />}
          colorClass="text-primary"
          highlight={stats.newMembersToday > 0}
        />
      </div>

      {/* System Health */}
      <Card>
        <CardContent className="p-4">
          <div className="flex items-center gap-3">
            <div className={`p-2 rounded-lg ${health.ok ? 'bg-green-500/10 text-green-700 dark:text-green-500' : 'bg-red-500/10 text-red-500'}`}>
              <HeartPulse className="h-5 w-5" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2">
                <span className={`inline-block h-2.5 w-2.5 rounded-full ${health.ok ? 'bg-green-500' : 'bg-red-500'}`} />
                <span className="font-medium text-sm">
                  {health.ok ? 'API Online' : 'API Offline'}
                </span>
              </div>
              {health.checkedAt && (
                <p className="text-xs text-muted-foreground mt-0.5">
                  Verificado em {health.checkedAt.toLocaleTimeString('pt-BR')}
                </p>
              )}
            </div>
            <Badge variant="outline" className="text-xs">
              Saúde do Sistema
            </Badge>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
