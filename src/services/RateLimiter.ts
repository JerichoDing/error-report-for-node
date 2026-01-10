export interface RateLimiterOptions {
  maxRequests: number;
  windowMs: number;
  skipSuccessful?: boolean;
}

interface RequestRecord {
  timestamp: number;
  successful: boolean;
}

/**
 * 速率限制器类，用于限制请求频率
 */
export class RateLimiter {
  private requests: RequestRecord[] = [];
  private options: RateLimiterOptions;

  /**
   * 创建速率限制器实例
   * @param options 速率限制配置选项
   */
  constructor(options: Partial<RateLimiterOptions> = {}) {
    this.options = {
      maxRequests: 10,
      windowMs: 60000, // 1 分钟
      skipSuccessful: true,
      ...options,
    };
  }

  /**
   * 检查是否允许发送请求
   * @returns 如果允许则返回 true
   */
  isAllowed(): boolean {
    this.cleanExpiredRequests();

    const relevantRequests = this.options.skipSuccessful
      ? this.requests.filter(req => !req.successful)
      : this.requests;

    return relevantRequests.length < this.options.maxRequests;
  }

  /**
   * 记录请求
   * @param successful 请求是否成功，默认为 true
   */
  recordRequest(successful: boolean = true): void {
    this.cleanExpiredRequests();

    this.requests.push({
      timestamp: Date.now(),
      successful,
    });
  }

  /**
   * 获取当前窗口内的请求数量
   * @returns 请求数量
   */
  getRequestCount(): number {
    this.cleanExpiredRequests();
    return this.requests.length;
  }

  /**
   * 获取剩余可用的请求数量
   * @returns 剩余请求数量
   */
  getRemainingRequests(): number {
    this.cleanExpiredRequests();

    const relevantRequests = this.options.skipSuccessful
      ? this.requests.filter(req => !req.successful)
      : this.requests;

    return Math.max(0, this.options.maxRequests - relevantRequests.length);
  }

  /**
   * 获取重置时间（时间戳）
   * @returns 重置时间戳，如果没有请求则返回 0
   */
  getResetTime(): number {
    if (this.requests.length === 0) {
      return 0;
    }

    const oldestRequest = Math.min(...this.requests.map(req => req.timestamp));
    return oldestRequest + this.options.windowMs;
  }

  /**
   * 重置速率限制器，清空所有请求记录
   */
  reset(): void {
    this.requests = [];
  }

  /**
   * 清理过期的请求记录
   */
  private cleanExpiredRequests(): void {
    const now = Date.now();
    const cutoff = now - this.options.windowMs;

    this.requests = this.requests.filter(req => req.timestamp > cutoff);
  }

  /**
   * 获取统计信息
   * @returns 包含剩余请求数、重置时间和当前请求数的对象
   */
  getStats(): { 
    remainingRequests: number; 
    resetTime: number; 
    currentRequests: number 
  } {
    this.cleanExpiredRequests();
    return {
      remainingRequests: this.getRemainingRequests(),
      resetTime: this.getResetTime(),
      currentRequests: this.requests.length
    };
  }
}
