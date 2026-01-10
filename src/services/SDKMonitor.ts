/// <reference types="node" />

export interface PerformanceMetric {
  operationType: string;
  startTime: number;
  endTime?: number;
  duration?: number;
  success?: boolean;
  error?: string;
}

export interface HealthReport {
  healthScore: number;
  totalOperations: number;
  successfulOperations: number;
  failedOperations: number;
  averageResponseTime: number;
  errorRate: number;
  memoryUsage: {
    rss: number;
    heapTotal: number;
    heapUsed: number;
    external: number;
    arrayBuffers: number;
  };
  uptime: number;
  recommendations: string[];
}

export interface MonitorConfig {
  maxMetricsHistory: number;
  healthCheckInterval: number;
  performanceThreshold: number;
  errorRateThreshold: number;
}

/**
 * SDK 监控器类，用于监控 SDK 的性能和健康状态
 */
export class SDKMonitor {
  private config: MonitorConfig;
  private performanceMetrics: PerformanceMetric[] = [];
  private activeOperations: Map<string, PerformanceMetric> = new Map();
  private healthCheckInterval?: ReturnType<typeof setInterval>;
  private startTime: number = Date.now();

  /**
   * 创建 SDK 监控器实例
   * @param config 监控配置
   */
  constructor(config: Partial<MonitorConfig> = {}) {
    this.config = {
      maxMetricsHistory: 1000,
      healthCheckInterval: 60000, // 1 分钟
      performanceThreshold: 5000, // 5 秒
      errorRateThreshold: 0.1, // 10%
      ...config,
    };

    this.startHealthChecks();
  }

  /**
   * 开始记录操作
   * @param operationType 操作类型
   * @returns 操作 ID
   */
  startOperation(operationType: string): string {
    const operationId = this.generateOperationId();
    const metric: PerformanceMetric = {
      operationType,
      startTime: Date.now(),
    };

    this.activeOperations.set(operationId, metric);
    return operationId;
  }

  /**
   * 结束操作记录
   * @param operationId 操作 ID
   * @param success 是否成功，默认为 true
   * @param error 可选的错误信息
   */
  endOperation(operationId: string, success: boolean = true, error?: string): void {
    const metric = this.activeOperations.get(operationId);
    if (!metric) {
      return;
    }

    metric.endTime = Date.now();
    metric.duration = metric.endTime - metric.startTime;
    metric.success = success;
    metric.error = error;

    this.activeOperations.delete(operationId);
    this.addMetric(metric);
  }

  /**
   * 记录操作
   * @param operationType 操作类型
   * @param duration 操作持续时间（毫秒）
   * @param success 是否成功，默认为 true
   * @param error 可选的错误信息
   */
  recordOperation(operationType: string, duration: number, success: boolean = true, error?: string): void {
    const metric: PerformanceMetric = {
      operationType,
      startTime: Date.now() - duration,
      endTime: Date.now(),
      duration,
      success,
      error,
    };

    this.addMetric(metric);
  }

  /**
   * 记录错误操作
   * @param operationType 操作类型
   * @param error 错误信息
   */
  recordError(operationType: string, error: string): void {
    this.recordOperation(operationType, 0, false, error);
  }

  /**
   * 记录成功操作
   * @param operationType 操作类型
   * @param duration 可选的持续时间（毫秒）
   */
  recordSuccess(operationType: string, duration?: number): void {
    this.recordOperation(operationType, duration || 0, true);
  }

  /**
   * 添加性能指标
   * @param metric 性能指标
   */
  private addMetric(metric: PerformanceMetric): void {
    this.performanceMetrics.push(metric);

    // Maintain max history size
    if (this.performanceMetrics.length > this.config.maxMetricsHistory) {
      this.performanceMetrics = this.performanceMetrics.slice(-this.config.maxMetricsHistory);
    }
  }

  /**
   * 生成操作 ID
   * @returns 唯一操作标识符
   */
  private generateOperationId(): string {
    return `op_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }

  /**
   * 启动健康检查
   */
  private startHealthChecks(): void {
    this.healthCheckInterval = setInterval(() => {
      const report = this.getHealthReport();
      
      if (report.healthScore < 70) {
        console.warn('SDK health degraded:', {
          score: report.healthScore,
          recommendations: report.recommendations,
        });
      }
    }, this.config.healthCheckInterval);
  }

  /**
   * 获取健康报告
   * @returns 健康报告对象
   */
  getHealthReport(): HealthReport {
    const metrics = this.performanceMetrics.slice(-100); // Last 100 operations
    const totalOperations = metrics.length;
    const successfulOperations = metrics.filter(m => m.success).length;
    const failedOperations = totalOperations - successfulOperations;
    
    const errorRate = totalOperations > 0 ? failedOperations / totalOperations : 0;
    
    const avgResponseTime = metrics.length > 0 
      ? metrics.reduce((sum, m) => sum + (m.duration || 0), 0) / metrics.length 
      : 0;

    const healthScore = this.calculateHealthScore(errorRate, avgResponseTime);
    const recommendations = this.generateRecommendations(errorRate, avgResponseTime, metrics);

    return {
      healthScore,
      totalOperations,
      successfulOperations,
      failedOperations,
      averageResponseTime: Math.round(avgResponseTime),
      errorRate: Math.round(errorRate * 100) / 100,
      memoryUsage: process.memoryUsage(),
      uptime: Date.now() - this.startTime,
      recommendations,
    };
  }

  /**
   * 计算健康分数
   * @param errorRate 错误率
   * @param avgResponseTime 平均响应时间（毫秒）
   * @returns 健康分数（0-100）
   */
  private calculateHealthScore(errorRate: number, avgResponseTime: number): number {
    let score = 100;

    // 惩罚高错误率
    if (errorRate > this.config.errorRateThreshold) {
      score -= (errorRate - this.config.errorRateThreshold) * 200;
    }

    // 惩罚慢响应时间
    if (avgResponseTime > this.config.performanceThreshold) {
      const slownessPenalty = Math.min(50, (avgResponseTime - this.config.performanceThreshold) / 100);
      score -= slownessPenalty;
    }

    // 惩罚高内存使用
    const memUsage = process.memoryUsage();
    const heapUsagePercent = memUsage.heapUsed / memUsage.heapTotal;
    if (heapUsagePercent > 0.8) {
      score -= (heapUsagePercent - 0.8) * 100;
    }

    return Math.max(0, Math.min(100, Math.round(score)));
  }

  /**
   * 生成建议
   * @param errorRate 错误率
   * @param avgResponseTime 平均响应时间（毫秒）
   * @param metrics 性能指标数组
   * @returns 建议字符串数组
   */
  private generateRecommendations(
    errorRate: number, 
    avgResponseTime: number, 
    metrics: PerformanceMetric[]
  ): string[] {
    const recommendations: string[] = [];

    if (errorRate > this.config.errorRateThreshold) {
      recommendations.push(`High error rate (${Math.round(errorRate * 100)}%). Check network connectivity and service availability.`);
    }

    if (avgResponseTime > this.config.performanceThreshold) {
      recommendations.push(`Slow response times (${Math.round(avgResponseTime)}ms). Consider increasing timeout or checking network latency.`);
    }

    const memUsage = process.memoryUsage();
    const heapUsagePercent = memUsage.heapUsed / memUsage.heapTotal;
    if (heapUsagePercent > 0.8) {
      recommendations.push(`High memory usage (${Math.round(heapUsagePercent * 100)}%). Consider reducing batch sizes or implementing memory cleanup.`);
    }

    // 检查特定的错误模式
    const recentErrors = metrics.filter(m => !m.success && m.endTime && m.endTime > Date.now() - 300000); // 最近 5 分钟
    if (recentErrors.length > 5) {
      const errorTypes = recentErrors.reduce((acc, m) => {
        const errorType = m.error ? m.error.split(':')[0] : 'Unknown';
        acc[errorType] = (acc[errorType] || 0) + 1;
        return acc;
      }, {} as Record<string, number>);

      const mostCommonError = Object.entries(errorTypes).sort(([,a], [,b]) => b - a)[0];
      if (mostCommonError) {
        recommendations.push(`Frequent ${mostCommonError[0]} errors (${mostCommonError[1]} in 5 min). Check service configuration.`);
      }
    }

    if (recommendations.length === 0) {
      recommendations.push('SDK operating normally.');
    }

    return recommendations;
  }

  /**
   * 获取性能指标
   * @param operationType 可选的操作类型过滤
   * @param limit 可选的限制数量
   * @returns 性能指标数组
   */
  getMetrics(operationType?: string, limit?: number): PerformanceMetric[] {
    let metrics = this.performanceMetrics;

    if (operationType) {
      metrics = metrics.filter(m => m.operationType === operationType);
    }

    if (limit) {
      metrics = metrics.slice(-limit);
    }

    return [...metrics];
  }

  /**
   * 获取操作统计信息
   * @param operationType 操作类型
   * @returns 操作统计信息对象
   */
  getOperationStats(operationType: string): {
    totalCount: number;
    successCount: number;
    errorCount: number;
    averageDuration: number;
    successRate: number;
  } {
    const metrics = this.performanceMetrics.filter(m => m.operationType === operationType);
    const totalCount = metrics.length;
    const successCount = metrics.filter(m => m.success).length;
    const errorCount = totalCount - successCount;
    
    const avgDuration = metrics.length > 0 
      ? metrics.reduce((sum, m) => sum + (m.duration || 0), 0) / metrics.length 
      : 0;
    
    const successRate = totalCount > 0 ? successCount / totalCount : 0;

    return {
      totalCount,
      successCount,
      errorCount,
      averageDuration: Math.round(avgDuration),
      successRate: Math.round(successRate * 100) / 100,
    };
  }

  /**
   * 清空所有性能指标
   */
  clearMetrics(): void {
    this.performanceMetrics = [];
    this.activeOperations.clear();
  }

  /**
   * 更新配置
   * @param updates 配置更新项
   */
  updateConfig(updates: Partial<MonitorConfig>): void {
    this.config = { ...this.config, ...updates };
  }

  /**
   * 获取配置
   * @returns 当前配置的副本
   */
  getConfig(): MonitorConfig {
    return { ...this.config };
  }

  /**
   * 销毁监控器，清理资源
   */
  destroy(): void {
    if (this.healthCheckInterval) {
      clearInterval(this.healthCheckInterval);
    }
    this.clearMetrics();
  }
}