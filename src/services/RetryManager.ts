export interface RetryConfig {
  maxAttempts: number;
  delay: number;
  exponentialBase: number;
  maxDelay?: number;
  jitter?: boolean;
}

export interface RetryStats {
  totalAttempts: number;
  successfulRetries: number;
  failedRetries: number;
  averageAttempts: number;
}

/**
 * 重试管理器类，用于管理失败操作的重试逻辑
 */
export class RetryManager {
  private config: RetryConfig;
  private stats: RetryStats = {
    totalAttempts: 0,
    successfulRetries: 0,
    failedRetries: 0,
    averageAttempts: 0,
  };

  /**
   * 创建重试管理器实例
   * @param config 重试配置
   */
  constructor(config: Partial<RetryConfig> = {}) {
    this.config = {
      maxAttempts: 3,
      delay: 1000,
      exponentialBase: 2,
      maxDelay: 30000, // 30 秒
      jitter: true,
      ...config,
    };
  }

  /**
   * 执行带重试的操作
   * @param operation 要执行的异步操作
   * @returns Promise<T> 操作结果
   */
  async executeWithRetry<T>(operation: () => Promise<T>): Promise<T> {
    let lastError: Error;
    let attempt = 0;

    while (attempt < this.config.maxAttempts) {
      try {
        this.stats.totalAttempts++;
        const result = await operation();
        
        if (attempt > 0) {
          this.stats.successfulRetries++;
        }
        
        this.updateAverageAttempts();
        return result;
      } catch (error) {
        lastError = error as Error;
        attempt++;

        if (attempt >= this.config.maxAttempts) {
          this.stats.failedRetries++;
          this.updateAverageAttempts();
          break;
        }

        const delay = this.calculateDelay(attempt);
        await this.sleep(delay);
      }
    }

    throw lastError!;
  }

  /**
   * 执行带重试和回调的操作
   * @param operation 要执行的异步操作
   * @param onRetry 可选的重试回调函数
   * @returns Promise<T> 操作结果
   */
  async executeWithCallback<T>(
    operation: () => Promise<T>,
    onRetry?: (attempt: number, error: Error) => void
  ): Promise<T> {
    let lastError: Error;
    let attempt = 0;

    while (attempt < this.config.maxAttempts) {
      try {
        this.stats.totalAttempts++;
        const result = await operation();
        
        if (attempt > 0) {
          this.stats.successfulRetries++;
        }
        
        this.updateAverageAttempts();
        return result;
      } catch (error) {
        lastError = error as Error;
        attempt++;

        if (attempt >= this.config.maxAttempts) {
          this.stats.failedRetries++;
          this.updateAverageAttempts();
          break;
        }

        if (onRetry) {
          onRetry(attempt, lastError);
        }

        const delay = this.calculateDelay(attempt);
        await this.sleep(delay);
      }
    }

    throw lastError!;
  }

  /**
   * 计算重试延迟时间
   * @param attempt 当前尝试次数
   * @returns 延迟时间（毫秒）
   */
  private calculateDelay(attempt: number): number {
    let delay = this.config.delay * Math.pow(this.config.exponentialBase, attempt - 1);
    
    // Apply maximum delay limit
    if (this.config.maxDelay) {
      delay = Math.min(delay, this.config.maxDelay);
    }
    
    // Add jitter to prevent thundering herd
    if (this.config.jitter) {
      delay = delay * (0.5 + Math.random() * 0.5);
    }
    
    return Math.floor(delay);
  }

  /**
   * 休眠指定毫秒数
   * @param ms 毫秒数
   * @returns Promise<void>
   */
  private sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  /**
   * 更新平均尝试次数
   */
  private updateAverageAttempts(): void {
    const totalOperations = this.stats.successfulRetries + this.stats.failedRetries;
    if (totalOperations > 0) {
      this.stats.averageAttempts = this.stats.totalAttempts / totalOperations;
    }
  }

  /**
   * 执行 HTTP 请求（带重试）
   * @param httpOperation HTTP 操作函数
   * @param isRetryableError 可选函数，用于判断错误是否可重试
   * @returns Promise<T> 操作结果
   */
  async executeHttpRequest<T>(
    httpOperation: () => Promise<T>,
    isRetryableError?: (error: Error) => boolean
  ): Promise<T> {
    return this.executeWithCallback(httpOperation, (attempt, error) => {
      if (isRetryableError && !isRetryableError(error)) {
        throw error; // Don't retry non-retryable errors
      }
      
      console.warn(`HTTP request failed (attempt ${attempt}), retrying...`, {
        error: error.message,
        nextRetryIn: this.calculateDelay(attempt + 1),
      });
    });
  }

  /**
   * 检查错误是否通常可重试
   * @param error 错误对象
   * @returns 如果错误可重试则返回 true
   */
  isRetryableError(error: Error): boolean {
    // 网络错误
    if (error.message.includes('ECONNRESET') ||
        error.message.includes('ENOTFOUND') ||
        error.message.includes('ETIMEDOUT') ||
        error.message.includes('ECONNREFUSED')) {
      return true;
    }

    // HTTP 状态码 - 首先明确检查不可重试的认证错误
    const statusCodeMatch = error.message.match(/HTTP (\d+)/);
    if (statusCodeMatch) {
      const statusCode = parseInt(statusCodeMatch[1], 10);
      // 永远不重试认证/授权错误
      if (statusCode === 401 || statusCode === 403) {
        return false;
      }
      // 仅重试特定的服务器错误和速率限制错误
      const retryableStatusCodes = [408, 429, 502, 503, 504];
      return retryableStatusCodes.includes(statusCode);
    }

    return false;
  }

  /**
   * 获取统计信息
   * @returns 重试统计信息
   */
  getStats(): RetryStats {
    return { ...this.stats };
  }

  /**
   * 重置统计信息
   */
  resetStats(): void {
    this.stats = {
      totalAttempts: 0,
      successfulRetries: 0,
      failedRetries: 0,
      averageAttempts: 0,
    };
  }

  /**
   * 更新配置
   * @param updates 配置更新项
   */
  updateConfig(updates: Partial<RetryConfig>): void {
    this.config = { ...this.config, ...updates };
  }

  /**
   * 获取配置
   * @returns 当前配置的副本
   */
  getConfig(): RetryConfig {
    return { ...this.config };
  }
}