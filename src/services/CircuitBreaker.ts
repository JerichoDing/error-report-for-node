/**
 * 熔断器状态类型
 */
export type CircuitBreakerState = 'CLOSED' | 'OPEN' | 'HALF_OPEN';

/**
 * 熔断器配置选项
 */
export interface CircuitBreakerOptions {
  /** 失败阈值，超过此数量将打开熔断器 */
  failureThreshold: number;
  /** 超时时间（毫秒） */
  timeout: number;
  /** 重置超时时间（毫秒），熔断器打开后等待此时间后进入半开状态 */
  resetTimeout: number;
}

/**
 * 熔断器类，用于防止在服务不可用时继续发送请求
 */
export class CircuitBreaker {
  private state: CircuitBreakerState = 'CLOSED';
  private failureCount = 0;
  private lastFailureTime = 0;
  private options: CircuitBreakerOptions;

  /**
   * 创建熔断器实例
   * @param options 熔断器配置选项
   */
  constructor(options: Partial<CircuitBreakerOptions> = {}) {
    this.options = {
      failureThreshold: 5,
      timeout: 30000, // 30 秒
      resetTimeout: 60000, // 1 分钟
      ...options,
    };
  }

  /**
   * 执行函数，通过熔断器保护
   * @param fn 要执行的异步函数
   * @returns Promise<T> 函数执行结果
   */
  async execute<T>(fn: () => Promise<T>): Promise<T> {
    if (this.state === 'OPEN') {
      if (Date.now() - this.lastFailureTime >= this.options.resetTimeout) {
        this.state = 'HALF_OPEN';
        this.failureCount = 0;
      } else {
        throw new Error('Circuit breaker is OPEN');
      }
    }

    try {
      const result = await Promise.race([fn(), this.createTimeoutPromise<T>()]);

      if (this.state === 'HALF_OPEN') {
        this.state = 'CLOSED';
        this.failureCount = 0;
      }

      return result;
    } catch (error) {
      this.recordFailure();
      throw error;
    }
  }

  /**
   * 记录失败
   */
  private recordFailure(): void {
    this.failureCount++;
    this.lastFailureTime = Date.now();

    if (this.failureCount >= this.options.failureThreshold) {
      this.state = 'OPEN';
    }
  }

  /**
   * 创建超时 Promise
   * @returns Promise<T> 超时后拒绝的 Promise
   */
  private createTimeoutPromise<T>(): Promise<T> {
    return new Promise<T>((_, reject) => {
      setTimeout(() => {
        reject(new Error('Circuit breaker timeout'));
      }, this.options.timeout);
    });
  }

  /**
   * 获取当前熔断器状态
   * @returns 当前状态
   */
  getState(): CircuitBreakerState {
    return this.state;
  }

  /**
   * 获取失败计数
   * @returns 失败次数
   */
  getFailureCount(): number {
    return this.failureCount;
  }

  /**
   * 重置熔断器状态
   */
  reset(): void {
    this.state = 'CLOSED';
    this.failureCount = 0;
    this.lastFailureTime = 0;
  }

  /**
   * 获取统计信息
   * @returns 包含状态、失败计数和最后失败时间的对象
   */
  getStats(): {
    state: CircuitBreakerState;
    failureCount: number;
    lastFailureTime: number;
  } {
    return {
      state: this.state,
      failureCount: this.failureCount,
      lastFailureTime: this.lastFailureTime
    };
  }
}
