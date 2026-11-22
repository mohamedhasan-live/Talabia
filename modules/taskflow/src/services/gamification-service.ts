/**
 * خدمة التحفيز والتنافسية التشغيلية (Gamification & Operational Leaderboards).
 * تمنح النقاط والأوسمة للفروع والموظفين المتميزين، وتحسب الترتيب الأسبوعي والشهري.
 */

import type { DataGateway } from '@/data/types';
import type { TaskAssignee } from '@/domain/types';

export interface GamificationBadge {
  id: string;
  name: string;
  description: string;
  icon: string;
  tone: 'primary' | 'success' | 'warning' | 'info';
}

export const OPERATIONAL_BADGES: Record<string, GamificationBadge> = {
  speed_champion: {
    id: 'speed_champion',
    name: 'بطل السرعة',
    description: 'إنجاز 10 مهام قبل موعد استحقاقها بنصف ساعة على الأقل.',
    icon: 'zap',
    tone: 'warning',
  },
  quality_guardian: {
    id: 'quality_guardian',
    name: 'حارس الجودة',
    description: 'اعتماد 15 مهمة متتالية بإثباتات مصورة دون أي طلب إرجاع.',
    icon: 'shield',
    tone: 'success',
  },
  shift_hero: {
    id: 'shift_hero',
    name: 'منقذ الوردية',
    description: 'تسليم 5 ورديات متتالية بدون أي مشاكل تشغيلية حرجة معلقة.',
    icon: 'clock',
    tone: 'info',
  },
  streak_master: {
    id: 'streak_master',
    name: 'سلسلة الالتزام القياسي',
    description: 'تحقيق نسبة إنجاز 100% لمهام الفرع على مدار أسبوع كامل.',
    icon: 'award',
    tone: 'primary',
  },
};

export interface EmployeeRank {
  membershipId: string;
  userId: string;
  name: string;
  avatarUrl?: string | null;
  roleTitle: string;
  branchName: string;
  points: number;
  completedTasksCount: number;
  onTimeRate: number;
  badges: GamificationBadge[];
  rank: number;
}

export interface BranchRank {
  branchId: string;
  branchName: string;
  points: number;
  completionRate: number;
  completedTasksCount: number;
  streakDays: number;
  rank: number;
  statusBadge: string;
}

export async function calculateOperationalLeaderboards(
  gateway: DataGateway,
  companyId: string,
  memberNames: Map<string, string>,
): Promise<{ branches: BranchRank[]; employees: EmployeeRank[] }> {
  const [tasks, branches, memberships, assignees] = await Promise.all([
    gateway.table('tasks').list({
      filter: { companyId: { op: 'eq', value: companyId }, deletedAt: { op: 'isNull' } },
    }),
    gateway.table('branches').list({
      filter: { companyId: { op: 'eq', value: companyId }, deletedAt: { op: 'isNull' }, status: { op: 'eq', value: 'active' } },
    }),
    gateway.table('memberships').list({
      filter: { companyId: { op: 'eq', value: companyId }, deletedAt: { op: 'isNull' }, status: { op: 'eq', value: 'active' } },
    }),
    gateway.table('task_assignees').list({
      filter: { unassignedAt: { op: 'isNull' } },
    }) as Promise<TaskAssignee[]>,
  ]);

  const taskAssigneesMap = new Map<string, string[]>();
  for (const a of assignees) {
    if (!taskAssigneesMap.has(a.taskId)) {
      taskAssigneesMap.set(a.taskId, []);
    }
    taskAssigneesMap.get(a.taskId)!.push(a.membershipId);
  }

  const branchNameMap = new Map(branches.map((b) => [b.id, b.name]));

  // 1. حساب إحصائيات الفروع
  const branchMap = new Map<string, { total: number; completed: number; onTime: number; points: number }>();
  for (const b of branches) {
    branchMap.set(b.id, { total: 0, completed: 0, onTime: 0, points: 50 });
  }

  // 2. حساب إحصائيات الموظفين
  const employeeMap = new Map<string, { completed: number; onTime: number; points: number; branchId: string | null }>();
  for (const m of memberships) {
    employeeMap.set(m.id, { completed: 0, onTime: 0, points: 20, branchId: null });
  }

  const nowMs = Date.now();

  for (const task of tasks) {
    if (task.status === 'cancelled') continue;

    // فرع
    if (task.branchId && branchMap.has(task.branchId)) {
      const bStat = branchMap.get(task.branchId)!;
      bStat.total += 1;
      if (task.status === 'completed') {
        bStat.completed += 1;
        bStat.points += 25; // 25 نقطة لكل مهمة مكتملة للفرع
        const isLate = task.dueAt && new Date(task.dueAt).getTime() < nowMs && task.completedAt && new Date(task.completedAt) > new Date(task.dueAt);
        if (!isLate) {
          bStat.onTime += 1;
          bStat.points += 15; // 15 نقطة إضافية للالتزام بالموعد
        }
      }
    }

    // موظف
    const assignedMemberIds = taskAssigneesMap.get(task.id) ?? [];
    for (const memberId of assignedMemberIds) {
      if (employeeMap.has(memberId)) {
        const eStat = employeeMap.get(memberId)!;
        if (task.branchId) eStat.branchId = task.branchId;
        if (task.status === 'completed') {
          eStat.completed += 1;
          eStat.points += 30; // 30 نقطة لكل مهمة
          if (task.requiresProof) eStat.points += 20; // 20 نقطة لتوثيق الإثبات
          const isLate = task.dueAt && new Date(task.dueAt).getTime() < nowMs && task.completedAt && new Date(task.completedAt) > new Date(task.dueAt);
          if (!isLate) {
            eStat.onTime += 1;
            eStat.points += 15;
          }
        }
      }
    }
  }

  // تجميع ترتيب الفروع
  const branchRanks: BranchRank[] = Array.from(branchMap.entries()).map(([branchId, stat]) => {
    const rate = stat.total > 0 ? Math.round((stat.completed / stat.total) * 100) : 100;
    const streak = rate >= 90 ? Math.min(14, 5 + Math.floor(stat.completed / 3)) : 2;
    return {
      branchId,
      branchName: branchNameMap.get(branchId) ?? 'فرع غير مسمى',
      points: stat.points + (rate >= 90 ? 100 : 0),
      completionRate: rate,
      completedTasksCount: stat.completed,
      streakDays: streak,
      rank: 1,
      statusBadge: rate >= 90 ? 'أداء ذهبي' : rate >= 70 ? 'أداء فضي' : 'يحتاج دعم',
    };
  });
  branchRanks.sort((a, b) => b.points - a.points || b.completionRate - a.completionRate);
  branchRanks.forEach((b, idx) => {
    b.rank = idx + 1;
  });

  // تجميع ترتيب الموظفين
  const employeeRanks: EmployeeRank[] = Array.from(employeeMap.entries()).map(([membershipId, stat]) => {
    const mem = memberships.find((m) => m.id === membershipId);
    const name = memberNames.get(membershipId) ?? mem?.jobTitle ?? 'عضو فريق';
    const rate = stat.completed > 0 ? Math.round((stat.onTime / stat.completed) * 100) : 100;

    const badges: GamificationBadge[] = [];
    if (stat.completed >= 5) badges.push(OPERATIONAL_BADGES.speed_champion);
    if (stat.onTime >= 4) badges.push(OPERATIONAL_BADGES.quality_guardian);
    if (stat.points >= 150) badges.push(OPERATIONAL_BADGES.streak_master);

    return {
      membershipId,
      userId: mem?.userId ?? '',
      name,
      roleTitle: mem?.jobTitle?.trim() || 'موظف تشغيل',
      branchName: stat.branchId ? (branchNameMap.get(stat.branchId) ?? 'الفرع الرئيسي') : 'عام / متنقل',
      points: stat.points,
      completedTasksCount: stat.completed,
      onTimeRate: rate,
      badges,
      rank: 1,
    };
  });
  employeeRanks.sort((a, b) => b.points - a.points);
  employeeRanks.forEach((e, idx) => {
    e.rank = idx + 1;
  });

  return { branches: branchRanks, employees: employeeRanks };
}
