import axios, { AxiosInstance } from 'axios';
import {
  ErrorExplorerConfig,
  InternalErrorExplorerConfig,
  ErrorData,
  RequestData,
  ServerData,
  UserContext,
} from '../types';
import { BreadcrumbManager } from './BreadcrumbManager';
import { OfflineQueue } from './OfflineQueue';
import { CircuitBreaker } from './CircuitBreaker';
import { RateLimiter } from './RateLimiter';
import * as os from 'os';
import * as process from 'process';

import { exec } from 'child_process';
import { promisify } from 'util';

const execAsync = promisify(exec);

/**
 * 错误报告器类，用于捕获和发送错误报告
 */
export class ErrorReporter {
  private config: InternalErrorExplorerConfig;
  private breadcrumbManager: BreadcrumbManager;
  private httpClient: AxiosInstance;
  private userContext: UserContext = {};
  private commitHash: string | null = null;
  private offlineQueue: OfflineQueue;
  private circuitBreaker: CircuitBreaker;
  private rateLimiter: RateLimiter;
  private queueProcessingInterval: ReturnType<typeof setInterval> | null = null;

  /**
   * 创建错误报告器实例
   * @param config 错误报告配置
   */
  constructor(config: ErrorExplorerConfig) {
    this.config = {
      environment: 'production',
      enabled: true,
      maxBreadcrumbs: 50,
      timeout: 5000,
      retries: 3,
      transport: 'https',
      // Default error handling callbacks
      onError: (error: Error, context?: Record<string, any>) => {
        console.error('ErrorExplorer:', error.message, context);
      },
      onWarning: (message: string, context?: Record<string, any>) => {
        console.warn('ErrorExplorer:', message, context);
      },
      // Offline queue defaults
      enableOfflineQueue: true,
      maxQueueSize: 100,
      // Rate limiting defaults
      enableRateLimit: true,
      maxRequestsPerMinute: 60,
      // Circuit breaker defaults
      enableCircuitBreaker: true,
      circuitBreakerThreshold: 5,
      circuitBreakerTimeout: 30000,
      ...config,
    };

    this.breadcrumbManager = new BreadcrumbManager(this.config.maxBreadcrumbs);

    // Initialize offline queue
    this.offlineQueue = new OfflineQueue({
      maxQueueSize: this.config.maxQueueSize,
      maxRetries: this.config.retries,
      onError: this.config.onError,
      onWarning: this.config.onWarning,
    });

    // Initialize circuit breaker
    this.circuitBreaker = new CircuitBreaker({
      failureThreshold: this.config.circuitBreakerThreshold,
      timeout: this.config.circuitBreakerTimeout,
      resetTimeout: this.config.circuitBreakerTimeout * 2,
    });

    // Initialize rate limiter
    this.rateLimiter = new RateLimiter({
      maxRequests: this.config.maxRequestsPerMinute,
      windowMs: 60000, // 1 minute
      skipSuccessful: true,
    });

    this.httpClient = axios.create({
      timeout: this.config.timeout,
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': `ErrorExplorer-Node/${process.version}`,
      },
    });

    if (this.config.userId || this.config.userEmail) {
      this.setUser({
        id: this.config.userId,
        email: this.config.userEmail,
      });
    }

    // 定期处理队列（不在测试环境中）
    if (this.config.enableOfflineQueue && process.env.NODE_ENV !== 'test') {
      this.startQueueProcessing();
    }
  }

  /**
   * 设置用户上下文
   * @param user 用户上下文信息
   */
  setUser(user: UserContext): void {
    this.userContext = { ...this.userContext, ...user };
  }

  /**
   * 添加面包屑记录
   * @param message 面包屑消息
   * @param category 分类，默认为 'custom'
   * @param level 日志级别，默认为 'info'
   * @param data 可选的数据对象
   */
  addBreadcrumb(
    message: string,
    category: string = 'custom',
    level: 'debug' | 'info' | 'warning' | 'error' = 'info',
    data?: Record<string, any>
  ): void {
    this.breadcrumbManager.addBreadcrumb({
      message,
      category,
      level,
      data,
    });
  }

  /**
   * 捕获异常
   * @param error 错误对象
   * @param context 可选的上下文信息
   * @param request 可选的请求对象
   * @returns Promise<void>
   */
  async captureException(error: Error, context?: Record<string, any>, request?: any): Promise<void> {
    if (!this.config.enabled) {
      return Promise.resolve();
    }

    const errorData = await this.formatError(error, context, request);

    if (this.config.beforeSend) {
      const processedData = this.config.beforeSend(errorData);
      if (!processedData) {
        return Promise.resolve();
      }
      return this.sendError(processedData);
    }

    return this.sendError(errorData);
  }

  /**
   * 捕获消息
   * @param message 消息内容
   * @param level 日志级别，默认为 'info'
   * @param context 可选的上下文信息
   * @returns Promise<void>
   */
  captureMessage(
    message: string,
    level: 'debug' | 'info' | 'warning' | 'error' = 'info',
    context?: Record<string, any>
  ): Promise<void> {
    const error = new Error(message);
    error.name = 'CapturedMessage';
    return this.captureException(error, { ...context, level });
  }

  /**
   * 格式化错误数据
   * @param error 错误对象
   * @param context 可选的上下文信息
   * @param request 可选的请求对象
   * @returns Promise<ErrorData> 格式化后的错误数据
   */
  private async formatError(error: Error, context?: Record<string, any>, request?: any): Promise<ErrorData> {
    const stack = error.stack || '';
    const lines = stack.split('\n');
    const firstLine = lines[1] || '';
    const match = firstLine.match(/\((.+):(\d+):(\d+)\)/) || firstLine.match(/at (.+):(\d+):(\d+)/);

    const file = match ? match[1] : 'unknown';
    const line = match ? parseInt(match[2], 10) : 0;

    const errorData: ErrorData = {
      message: error.message,
      exception_class: error.constructor.name,
      stack_trace: stack,
      file,
      line,
      project: this.config.projectName,
      environment: this.config.environment,
      commitHash: await this.getCommitHash(),
      timestamp: new Date().toISOString(),
      server: this.getServerData(),
      breadcrumbs: this.breadcrumbManager.getBreadcrumbs(),
      user: Object.keys(this.userContext).length > 0 ? this.userContext : undefined,
      context,
    };

    if (request) {
      errorData.request = this.formatRequest(request);
      if (request.res && request.res.statusCode) {
        errorData.http_status = request.res.statusCode;
      }
    }

    return errorData;
  }

  /**
   * 检测 Git 提交哈希
   * @returns Promise<string | null> 提交哈希或 null
   */
  private async detectCommitHash(): Promise<string | null> {
    try {
      const { stdout } = await execAsync('git rev-parse HEAD', { timeout: 1000 });
      return stdout.trim();
    } catch {
      return null;
    }
  }

  /**
   * 获取 Git 提交哈希
   * @returns Promise<string | null> 提交哈希或 null
   */
  private async getCommitHash(): Promise<string | null> {
    if (this.commitHash === null) {
      this.commitHash = await this.detectCommitHash();
    }
    return this.commitHash;
  }

  /**
   * 格式化请求数据
   * @param req 请求对象
   * @returns 格式化后的请求数据
   */
  private formatRequest(req: any): RequestData {
    const request: RequestData = {};

    if (req.url) request.url = req.url;
    if (req.method) request.method = req.method;
    if (req.headers) {
      request.headers = { ...req.headers };
      if (request.headers) {
        delete request.headers.authorization;
        delete request.headers.cookie;
      }
    }
    if (req.query) request.query = req.query;
    if (req.body && typeof req.body === 'object') {
      request.body = { ...req.body };
      this.sanitizeBody(request.body);
    }
    if (req.ip) request.ip = req.ip;
    if (req.get && req.get('user-agent')) request.user_agent = req.get('user-agent');

    return request;
  }

  /**
   * 清理请求体中的敏感数据
   * @param body 请求体对象
   */
  private sanitizeBody(body: any): void {
    const sensitiveFields = ['password', 'token', 'secret', 'key', 'auth', 'authorization'];

    if (typeof body === 'object' && body !== null) {
      for (const key in body) {
        if (sensitiveFields.some(field => key.toLowerCase().includes(field))) {
          body[key] = '[FILTERED]';
        } else if (typeof body[key] === 'object') {
          this.sanitizeBody(body[key]);
        }
      }
    }
  }

  /**
   * 获取服务器数据
   * @returns 服务器数据对象
   */
  private getServerData(): ServerData {
    const memUsage = process.memoryUsage();

    return {
      node_version: process.version,
      platform: os.platform(),
      arch: os.arch(),
      memory_usage: memUsage.heapUsed,
      uptime: process.uptime(),
      pid: process.pid,
    };
  }

  /**
   * 发送错误数据
   * @param errorData 错误数据
   * @returns Promise<void>
   */
  private async sendError(errorData: ErrorData): Promise<void> {
    // 检查速率限制
    if (this.config.enableRateLimit && !this.rateLimiter.isAllowed()) {
      if (this.config.enableOfflineQueue) {
        this.offlineQueue.enqueue(errorData);
        this.config.onWarning('Rate limited, queued for later sending', { errorData });
        return;
      } else {
        this.config.onWarning('Rate limited, dropping error', { errorData });
        return;
      }
    }

    try {
      // 如果启用了熔断器，使用熔断器
      if (this.config.enableCircuitBreaker) {
        await this.circuitBreaker.execute(async () => {
          await this.httpClient.post(this.config.webhookUrl, errorData);
        });
      } else {
        await this.httpClient.post(this.config.webhookUrl, errorData);
      }

      // 记录成功请求
      if (this.config.enableRateLimit) {
        this.rateLimiter.recordRequest(true);
      }
    } catch (error) {
      // 记录失败请求
      if (this.config.enableRateLimit) {
        this.rateLimiter.recordRequest(false);
      }

      // 如果启用了离线队列，加入队列等待稍后发送
      if (this.config.enableOfflineQueue) {
        this.offlineQueue.enqueue(errorData);
        this.config.onWarning(
          'Failed to send error, queued for later',
          { error: (error as Error).message, errorData }
        );
      } else {
        this.config.onError(
          new Error('Failed to send error: ' + (error as Error).message),
          { originalError: error, errorData }
        );
      }
    }
  }

  /**
   * 延迟指定毫秒数
   * @param ms 毫秒数
   * @returns Promise<void>
   */
  private delay(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  /**
   * 获取面包屑管理器
   * @returns 面包屑管理器实例
   */
  getBreadcrumbManager(): BreadcrumbManager {
    return this.breadcrumbManager;
  }

  /**
   * 获取配置
   * @returns 当前配置的副本
   */
  getConfig(): InternalErrorExplorerConfig {
    return { ...this.config };
  }

  /**
   * 获取队列大小
   * @returns 队列中的项目数量
   */
  getQueueSize(): number {
    return this.offlineQueue.getQueueSize();
  }

  /**
   * 获取熔断器状态
   * @returns 熔断器状态字符串
   */
  getCircuitBreakerState(): string {
    return this.circuitBreaker.getState();
  }

  /**
   * 获取速率限制信息
   * @returns 包含剩余请求数和重置时间的对象
   */
  getRateLimitInfo(): { remaining: number; resetTime: number } {
    return {
      remaining: this.rateLimiter.getRemainingRequests(),
      resetTime: this.rateLimiter.getResetTime(),
    };
  }

  /**
   * 刷新队列，尝试发送所有待发送的错误数据
   * @returns Promise<void>
   */
  async flushQueue(): Promise<void> {
    await this.processOfflineQueue();
  }

  /**
   * 清空队列
   */
  clearQueue(): void {
    this.offlineQueue.clearQueue();
  }

  /**
   * 启动队列处理
   */
  private startQueueProcessing(): void {
    // 每 30 秒处理一次队列
    this.queueProcessingInterval = setInterval(() => {
      this.processOfflineQueue().catch(error => {
        this.config.onWarning('Queue processing failed', { error: error.message });
      });
    }, 30000);
  }

  /**
   * 销毁错误报告器，清理资源
   */
  destroy(): void {
    if (this.queueProcessingInterval) {
      clearInterval(this.queueProcessingInterval);
      this.queueProcessingInterval = null;
    }
  }

  /**
   * 处理错误
   * @param error 错误对象
   * @param context 可选的上下文信息
   */
  handleError(error: Error, context?: Record<string, any>): void {
    this.config.onError(error, context);
  }

  /**
   * 处理警告
   * @param message 警告消息
   * @param context 可选的上下文信息
   */
  handleWarning(message: string, context?: Record<string, any>): void {
    this.config.onWarning(message, context);
  }

  /**
   * 处理离线队列
   * @returns Promise<void>
   */
  private async processOfflineQueue(): Promise<void> {
    await this.offlineQueue.processQueue(async (errorData: ErrorData) => {
      // Send directly without going through rate limiting again
      if (this.config.enableCircuitBreaker) {
        await this.circuitBreaker.execute(async () => {
          await this.httpClient.post(this.config.webhookUrl, errorData);
        });
      } else {
        await this.httpClient.post(this.config.webhookUrl, errorData);
      }
    });
  }
}
