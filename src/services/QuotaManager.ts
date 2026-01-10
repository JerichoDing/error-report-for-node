export interface QuotaConfig {
  dailyLimit: number;
  monthlyLimit: number;
  payloadSizeLimit: number;
  burstLimit: number;
  burstWindowMs: number;
}

export interface QuotaStats {
  dailyUsage: number;
  monthlyUsage: number;
  dailyRemaining: number;
  monthlyRemaining: number;
  burstUsage: number;
  burstRemaining: number;
  isOverQuota: boolean;
  nextResetTime: number;
}

export interface QuotaResult {
  allowed: boolean;
  reason?: string;
  quotaStats: QuotaStats;
}

/**
 * 配额管理器类，用于管理错误报告的配额限制
 */
export class QuotaManager {
  private config: QuotaConfig;
  private dailyCount: number = 0;
  private monthlyCount: number = 0;
  private totalBytes: number = 0;
  private burstTimestamps: number[] = [];
  private lastResetDate: string;
  private lastResetMonth: string;
  private dailyResetInterval?: NodeJS.Timeout;
  private monthlyResetInterval?: NodeJS.Timeout;

  /**
   * 创建配额管理器实例
   * @param config 配额配置
   */
  constructor(config: Partial<QuotaConfig> = {}) {
    this.config = {
      dailyLimit: 1000,
      monthlyLimit: 10000,
      payloadSizeLimit: 512000, // 500KB
      burstLimit: 10,
      burstWindowMs: 60000, // 1 分钟
      ...config,
    };

    const now = new Date();
    this.lastResetDate = this.getDateKey(now);
    this.lastResetMonth = this.getMonthKey(now);
    this.loadFromStorage();
    this.scheduleDailyReset();
  }

  /**
   * 检查是否可以发送错误
   * @param payloadSize 负载大小（字节），默认为 0
   * @returns 配额检查结果
   */
  canSendError(payloadSize: number = 0): QuotaResult {
    this.cleanupOldData();
    const stats = this.getStats();

    // 检查负载大小限制
    if (payloadSize > this.config.payloadSizeLimit) {
      return {
        allowed: false,
        reason: `Payload size (${payloadSize}) exceeds limit (${this.config.payloadSizeLimit})`,
        quotaStats: stats,
      };
    }

    // 检查突发限制
    this.cleanupBurstTimestamps();
    if (this.burstTimestamps.length >= this.config.burstLimit) {
      return {
        allowed: false,
        reason: 'Burst limit exceeded',
        quotaStats: stats,
      };
    }

    // 检查每日限制
    if (this.dailyCount >= this.config.dailyLimit) {
      return {
        allowed: false,
        reason: 'Daily quota exceeded',
        quotaStats: stats,
      };
    }

    // 检查每月限制
    if (this.monthlyCount >= this.config.monthlyLimit) {
      return {
        allowed: false,
        reason: 'Monthly quota exceeded',
        quotaStats: stats,
      };
    }

    return {
      allowed: true,
      quotaStats: stats,
    };
  }

  /**
   * 记录使用量
   * @param payloadSize 负载大小（字节），默认为 0
   */
  recordUsage(payloadSize: number = 0): void {
    this.cleanupOldData();
    
    const now = Date.now();
    this.dailyCount++;
    this.monthlyCount++;
    this.totalBytes += payloadSize;
    this.burstTimestamps.push(now);
    
    this.saveToStorage();
  }

  /**
   * 清理过期数据
   */
  private cleanupOldData(): void {
    const now = new Date();
    const currentDate = this.getDateKey(now);
    const currentMonth = this.getMonthKey(now);

    // 如果日期改变，重置每日计数
    if (currentDate !== this.lastResetDate) {
      this.dailyCount = 0;
      this.lastResetDate = currentDate;
    }

    // 如果月份改变，重置每月计数
    if (currentMonth !== this.lastResetMonth) {
      this.monthlyCount = 0;
      this.totalBytes = 0;
      this.lastResetMonth = currentMonth;
    }

    this.cleanupBurstTimestamps();
  }

  /**
   * 清理过期的突发时间戳
   */
  private cleanupBurstTimestamps(): void {
    const now = Date.now();
    const cutoff = now - this.config.burstWindowMs;
    this.burstTimestamps = this.burstTimestamps.filter(timestamp => timestamp > cutoff);
  }

  /**
   * 获取日期键（YYYY-MM-DD 格式）
   * @param date 日期对象
   * @returns 日期键字符串
   */
  private getDateKey(date: Date): string {
    return date.toISOString().split('T')[0];
  }

  /**
   * 获取月份键（YYYY-MM 格式）
   * @param date 日期对象
   * @returns 月份键字符串
   */
  private getMonthKey(date: Date): string {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
  }

  /**
   * 获取配额统计信息
   * @returns 配额统计信息
   */
  getStats(): QuotaStats {
    this.cleanupOldData();
    
    const now = new Date();
    const tomorrow = new Date(now);
    tomorrow.setDate(tomorrow.getDate() + 1);
    tomorrow.setHours(0, 0, 0, 0);

    return {
      dailyUsage: this.dailyCount,
      monthlyUsage: this.monthlyCount,
      dailyRemaining: Math.max(0, this.config.dailyLimit - this.dailyCount),
      monthlyRemaining: Math.max(0, this.config.monthlyLimit - this.monthlyCount),
      burstUsage: this.burstTimestamps.length,
      burstRemaining: Math.max(0, this.config.burstLimit - this.burstTimestamps.length),
      isOverQuota: this.dailyCount >= this.config.dailyLimit || 
                   this.monthlyCount >= this.config.monthlyLimit ||
                   this.burstTimestamps.length >= this.config.burstLimit,
      nextResetTime: tomorrow.getTime(),
    };
  }

  /**
   * 重置所有配额
   */
  resetQuotas(): void {
    this.dailyCount = 0;
    this.monthlyCount = 0;
    this.totalBytes = 0;
    this.burstTimestamps = [];
    this.saveToStorage();
  }

  /**
   * 安排每日重置
   */
  private scheduleDailyReset(): void {
    const now = new Date();
    const tomorrow = new Date(now);
    tomorrow.setDate(tomorrow.getDate() + 1);
    tomorrow.setHours(0, 0, 0, 0);
    
    const msUntilMidnight = tomorrow.getTime() - now.getTime();
    
    this.dailyResetInterval = setTimeout(() => {
      this.dailyCount = 0;
      this.lastResetDate = this.getDateKey(new Date());
      this.saveToStorage();
      
      // Schedule the next reset
      this.scheduleDailyReset();
    }, msUntilMidnight);
  }

  /**
   * 保存到存储（当前仅在内存中）
   * 在实际应用中，可以持久化到文件或数据库
   */
  private saveToStorage(): void {
    // 在实际的 Node.js 应用中，你可能希望将其持久化到文件或数据库
    // 目前，我们仅在内存中保存
    // TODO: 如果需要，添加基于文件的持久化
  }

  /**
   * 从存储加载（当前未实现）
   */
  private loadFromStorage(): void {
    // TODO: 如果实现了持久化存储，则从存储加载
  }

  /**
   * 更新配置
   * @param updates 配置更新项
   */
  updateConfig(updates: Partial<QuotaConfig>): void {
    this.config = { ...this.config, ...updates };
  }

  /**
   * 获取配置
   * @returns 当前配置的副本
   */
  getConfig(): QuotaConfig {
    return { ...this.config };
  }

  /**
   * 销毁配额管理器，清理资源
   */
  destroy(): void {
    if (this.dailyResetInterval) {
      clearTimeout(this.dailyResetInterval);
    }
    if (this.monthlyResetInterval) {
      clearTimeout(this.monthlyResetInterval);
    }
  }
}