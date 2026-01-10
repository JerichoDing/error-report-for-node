import axios, { AxiosInstance, AxiosError } from 'axios';
import { BreadcrumbManager } from './BreadcrumbManager';
import { RateLimiter } from './RateLimiter';
import { OfflineQueue } from './OfflineQueue';
import { CircuitBreaker } from './CircuitBreaker';
import { QuotaManager } from './QuotaManager';
import { RetryManager } from './RetryManager';
import { SDKMonitor } from './SDKMonitor';
import { SecurityValidator } from './SecurityValidator';
import { BatchManager } from './BatchManager';
import { CompressionService } from './CompressionService';
import { ErrorData, ErrorExplorerConfig } from '../types';

export interface EnhancedErrorReporterConfig extends ErrorExplorerConfig {
  // Enhanced configuration options
  quota?: {
    dailyLimit?: number;
    monthlyLimit?: number;
    payloadSizeLimit?: number;
    burstLimit?: number;
    burstWindowMs?: number;
  };
  retry?: {
    maxAttempts?: number;
    delay?: number;
    exponentialBase?: number;
    maxDelay?: number;
  };
  security?: {
    requireHttps?: boolean;
    validateTokens?: boolean;
    maxPayloadSize?: number;
    enableSanitization?: boolean;
  };
  batch?: {
    enabled?: boolean;
    batchSize?: number;
    batchTimeout?: number;
    maxPayloadSize?: number;
  };
  compression?: {
    enabled?: boolean;
    threshold?: number;
    level?: number;
  };
  monitoring?: {
    enabled?: boolean;
    healthCheckInterval?: number;
    performanceThreshold?: number;
  };
  // Additional properties to match with base config
  rateLimit?: {
    requestsPerMinute?: number;
  };
  offlineQueue?: {
    maxSize?: number;
  };
  circuitBreaker?: {
    failureThreshold?: number;
    resetTimeout?: number;
  };
}

/**
 * 增强型错误报告器类，提供更丰富的错误报告功能
 */
export class EnhancedErrorReporter {
  private webhookUrl: string;
  private projectName: string;
  private environment: string;
  private httpClient: AxiosInstance;
  private enabled: boolean;

  // 增强服务
  private breadcrumbManager!: BreadcrumbManager;
  private rateLimiter!: RateLimiter;
  private offlineQueue!: OfflineQueue;
  private circuitBreaker!: CircuitBreaker;
  private quotaManager?: QuotaManager;
  private retryManager?: RetryManager;
  private sdkMonitor?: SDKMonitor;
  private securityValidator?: SecurityValidator;
  private batchManager?: BatchManager;
  private compressionService?: CompressionService;

  private config: EnhancedErrorReporterConfig;

  /**
   * 创建增强型错误报告器实例
   * @param config 增强型错误报告配置
   */
  constructor(config: EnhancedErrorReporterConfig) {
    this.config = config;
    this.webhookUrl = config.webhookUrl;
    this.projectName = config.projectName;
    this.environment = config.environment || 'production';
    this.enabled = config.enabled !== false;

    this.httpClient = axios.create({
      timeout: config.timeout || 5000,
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'ErrorExplorer-NodeJS-Enhanced/2.0.0',
      },
    });

    this.initializeServices();
  }

  /**
   * 初始化服务
   */
  private initializeServices(): void {
    // 核心服务（始终初始化）
    this.breadcrumbManager = new BreadcrumbManager(this.config.maxBreadcrumbs || 50);
    this.rateLimiter = new RateLimiter({
      maxRequests: this.config.rateLimit?.requestsPerMinute || 60,
      windowMs: 60000
    });
    this.offlineQueue = new OfflineQueue({
      maxQueueSize: this.config.offlineQueue?.maxSize || 100
    });
    this.circuitBreaker = new CircuitBreaker({
      failureThreshold: this.config.circuitBreaker?.failureThreshold || 5,
      resetTimeout: this.config.circuitBreaker?.resetTimeout || 30000,
    });

    // 增强服务（条件初始化）
    if (this.config.quota) {
      this.quotaManager = new QuotaManager(this.config.quota);
    }

    if (this.config.retry) {
      this.retryManager = new RetryManager(this.config.retry);
    }

    if (this.config.monitoring?.enabled !== false) {
      this.sdkMonitor = new SDKMonitor({
        healthCheckInterval: this.config.monitoring?.healthCheckInterval || 60000,
        performanceThreshold: this.config.monitoring?.performanceThreshold || 5000,
      });
    }

    if (this.config.security) {
      this.securityValidator = new SecurityValidator(this.config.security);
    }

    if (this.config.batch?.enabled) {
      this.batchManager = new BatchManager({
        batchSize: this.config.batch.batchSize || 10,
        batchTimeout: this.config.batch.batchTimeout || 5000,
        maxPayloadSize: this.config.batch.maxPayloadSize,
      });
      this.batchManager.setSendFunction(async (batch) => {
        await this.sendBatch(batch);
      });
    }

    if (this.config.compression?.enabled) {
      this.compressionService = new CompressionService({
        threshold: this.config.compression.threshold || 1024,
        level: this.config.compression.level || 6,
      });
    }

    // 设置离线队列发送函数
    this.offlineQueue.setSendFunction((data: ErrorData) => this.sendErrorData(data));
  }

  /**
   * 报告错误
   * @param error 错误对象
   * @param context 可选的上下文信息
   * @returns Promise<void>
   */
  async reportError(error: Error, context?: any): Promise<void> {
    if (!this.enabled) {
      return;
    }

    try {
      // 开始监控
      const operationId = this.sdkMonitor?.startOperation('error_report') || '';

      // 构建错误数据
      const errorData: ErrorData = {
        message: error.message,
        exception_class: error.name,
        stack_trace: error.stack || '',
        file: '',
        line: 0,
        timestamp: new Date().toISOString(),
        project: this.projectName,
        environment: this.environment,
        breadcrumbs: this.breadcrumbManager.getBreadcrumbs(),
        context: context || {},
      };

      // 安全验证
      if (this.securityValidator) {
        const validation = this.securityValidator.validateErrorData(errorData);
        if (!validation.valid) {
          this.sdkMonitor?.endOperation(operationId, false, 'Validation failed');
          console.warn('Error data validation failed:', validation.errors);
          return;
        }

        // 清理敏感数据
        const sanitizedData = this.securityValidator.sanitizeSensitiveData(errorData);
        Object.assign(errorData, sanitizedData);
      }

      // 检查配额
      if (this.quotaManager) {
        const payloadSize = JSON.stringify(errorData).length;
        const quotaResult = this.quotaManager.canSendError(payloadSize);
        
        if (!quotaResult.allowed) {
          this.sdkMonitor?.endOperation(operationId, false, quotaResult.reason);
          console.warn('Quota exceeded:', quotaResult.reason);
          
          // 加入队列等待离线处理
          this.offlineQueue.add(errorData);
          return;
        }

        this.quotaManager.recordUsage(payloadSize);
      }

      // 检查速率限制
      const errorHash = this.generateErrorHash(error);
      if (!this.rateLimiter.isAllowed()) {
        this.sdkMonitor?.endOperation(operationId, false, 'Rate limited');
        return;
      }

      // 如果启用且数据足够大，则压缩
      let processedData: ErrorData | string = errorData;
      if (this.compressionService && this.compressionService.shouldCompress(errorData)) {
        processedData = await this.compressionService.compress(errorData);
      }

      // 通过批处理或直接发送
      if (this.batchManager) {
        this.batchManager.addToBatch(errorData);
        this.rateLimiter.recordRequest(true);
        this.sdkMonitor?.endOperation(operationId, true);
      } else {
        await this.sendErrorWithRetry(processedData);
        this.rateLimiter.recordRequest(true);
        this.sdkMonitor?.endOperation(operationId, true);
      }

    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : String(err);
      this.sdkMonitor?.recordError('internal_error', errorMessage);
      
      // 回退到离线队列
      const errorData: ErrorData = {
        message: error.message,
        exception_class: error.name,
        stack_trace: error.stack || '',
        file: '',
        line: 0,
        timestamp: new Date().toISOString(),
        project: this.projectName,
        environment: this.environment,
        breadcrumbs: this.breadcrumbManager.getBreadcrumbs(),
        context: context || {},
      };
      
      this.offlineQueue.add(errorData);
      console.warn('Error reporting failed, added to offline queue:', errorMessage);
    }
  }

  /**
   * 发送错误数据（带重试）
   * @param data 错误数据或压缩后的字符串
   * @returns Promise<void>
   */
  private async sendErrorWithRetry(data: ErrorData | string): Promise<void> {
    if (this.retryManager) {
      return this.retryManager.executeHttpRequest(
        () => this.sendViaCircuitBreaker(data),
        (error) => this.retryManager!.isRetryableError(error)
      );
    } else {
      return this.sendViaCircuitBreaker(data);
    }
  }

  /**
   * 通过熔断器发送数据
   * @param data 错误数据或压缩后的字符串
   * @returns Promise<void>
   */
  private async sendViaCircuitBreaker(data: ErrorData | string): Promise<void> {
    return this.circuitBreaker.execute(() => {
      if (typeof data === 'string') {
        // Compressed data
        return this.sendCompressedData(data);
      } else {
        return this.sendErrorData(data);
      }
    });
  }

  /**
   * 发送错误数据
   * @param data 错误数据
   * @returns Promise<void>
   */
  private async sendErrorData(data: ErrorData): Promise<void> {
    const response = await this.httpClient.post(this.webhookUrl, data);
    
    if (response.status < 200 || response.status >= 300) {
      throw new Error(`HTTP ${response.status}: ${response.statusText}`);
    }
  }

  /**
   * 发送压缩数据
   * @param compressedData 压缩后的 base64 编码字符串
   * @returns Promise<void>
   */
  private async sendCompressedData(compressedData: string): Promise<void> {
    const response = await this.httpClient.post(this.webhookUrl, {
      compressed: true,
      data: compressedData,
      metadata: {
        compression: 'gzip-base64',
        sdk: 'nodejs-enhanced',
        version: '2.0.0',
      },
    });
    
    if (response.status < 200 || response.status >= 300) {
      throw new Error(`HTTP ${response.status}: ${response.statusText}`);
    }
  }

  /**
   * 发送批处理数据
   * @param batch 错误数据批次
   * @returns Promise<void>
   */
  private async sendBatch(batch: ErrorData[]): Promise<void> {
    const batchPayload = {
      type: 'batch',
      errors: batch,
      timestamp: new Date().toISOString(),
      count: batch.length,
    };

    // 如果服务可用且数据足够大，则压缩批处理
    if (this.compressionService && this.compressionService.shouldCompress(batchPayload)) {
      const compressedBatch = await this.compressionService.compress(batchPayload);
      await this.sendCompressedData(compressedBatch);
    } else {
      const response = await this.httpClient.post(this.webhookUrl, batchPayload);
      
      if (response.status < 200 || response.status >= 300) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }
    }
  }

  /**
   * 生成错误哈希
   * @param error 错误对象
   * @returns 错误哈希字符串
   */
  private generateErrorHash(error: Error): string {
    // 增强的指纹，结合堆栈跟踪签名和消息
    const stackSignature = this.extractStackSignature(error.stack || '', 3);
    const messageSignature = (error.message || '').substring(0, 100);
    const errorType = error.constructor.name;
    
    // 组合签名
    const combined = `${stackSignature}|${messageSignature}|${errorType}`;
    
    // 使用加密哈希以确保一致性
    const crypto = require('crypto');
    return crypto.createHash('sha256').update(combined).digest('hex').substring(0, 32);
  }

  /**
   * 提取堆栈跟踪签名，通过获取前 N 个有意义的帧
   * 并规范化行号以避免过度分段
   * @param stackTrace 堆栈跟踪字符串
   * @param depth 深度，默认为 3
   * @returns 堆栈签名字符串
   */
  private extractStackSignature(stackTrace: string, depth: number = 3): string {
    if (!stackTrace) return '';
    
    const lines = stackTrace.split('\n');
    
    // 过滤有意义的帧（忽略 Node.js 内部和模块）
    const meaningfulFrames = lines.filter(line => {
      const trimmed = line.trim();
      return trimmed && 
             (trimmed.includes('at ') || trimmed.includes('    at ')) &&
             !trimmed.includes('node_modules/') &&
             !trimmed.includes('internal/') &&
             !trimmed.includes('(node:') &&
             (trimmed.includes('.js') || trimmed.includes('.ts') || trimmed.includes('<anonymous>'));
    });
    
    // 取前 N 个帧
    const frames = meaningfulFrames.slice(0, depth);
    
    // 规范化每个帧（移除特定的行号和列号）
    const normalizedFrames = frames.map(frame => {
      return frame.replace(/:\d+:\d+/g, ':XX:XX').replace(/:\d+/g, ':XX');
    });
    
    return normalizedFrames.join('|');
  }

  /**
   * 添加面包屑记录
   * @param message 面包屑消息
   * @param category 可选的分类
   * @param level 可选的日志级别
   * @param data 可选的数据对象
   */
  addBreadcrumb(message: string, category?: string, level?: string, data?: any): void {
    this.breadcrumbManager.addBreadcrumb({
      message,
      category: category || 'custom',
      level: (level || 'info') as any,
      data
    });
  }

  /**
   * 记录导航
   * @param from 来源路径
   * @param to 目标路径
   */
  logNavigation(from: string, to: string): void {
    this.breadcrumbManager.logNavigation(from, to);
  }

  /**
   * 记录用户操作
   * @param action 操作名称
   * @param data 可选的数据对象
   */
  logUserAction(action: string, data?: any): void {
    this.breadcrumbManager.logUserAction(action, data);
  }

  /**
   * 记录 HTTP 请求
   * @param method HTTP 方法
   * @param url 请求 URL
   * @param statusCode 可选的 HTTP 状态码
   */
  logHttpRequest(method: string, url: string, statusCode?: number): void {
    this.breadcrumbManager.logHttpRequest(method, url, statusCode);
  }

  /**
   * 清空面包屑记录
   */
  clearBreadcrumbs(): void {
    this.breadcrumbManager.clearBreadcrumbs();
  }

  /**
   * 刷新所有待发送的数据
   * @returns Promise<void>
   */
  async flush(): Promise<void> {
    const promises: Promise<any>[] = [];

    // 刷新批处理管理器
    if (this.batchManager) {
      promises.push(this.batchManager.flush());
    }

    // 刷新离线队列
    promises.push(this.offlineQueue.flush());

    await Promise.all(promises);
  }

  /**
   * 获取统计信息
   * @returns 包含所有服务统计信息的对象
   */
  getStats(): any {
    return {
      rateLimiter: this.rateLimiter.getStats(),
      offlineQueue: this.offlineQueue.getStats(),
      circuitBreaker: this.circuitBreaker.getStats(),
      breadcrumbs: {
        count: this.breadcrumbManager.getBreadcrumbs().length,
        maxSize: this.breadcrumbManager.getMaxBreadcrumbs(),
      },
      quota: this.quotaManager?.getStats(),
      retry: this.retryManager?.getStats(),
      monitor: this.sdkMonitor?.getHealthReport(),
      batch: this.batchManager?.getStats(),
      compression: this.compressionService?.getStats(),
    };
  }

  /**
   * 获取健康报告
   * @returns 健康报告对象
   */
  getHealthReport(): any {
    return this.sdkMonitor?.getHealthReport() || { status: 'monitoring_disabled' };
  }

  /**
   * 更新配置
   * @param updates 配置更新项
   */
  updateConfig(updates: Partial<EnhancedErrorReporterConfig>): void {
    this.config = { ...this.config, ...updates };

    // 更新服务配置
    if (updates.quota && this.quotaManager) {
      this.quotaManager.updateConfig(updates.quota);
    }

    if (updates.retry && this.retryManager) {
      this.retryManager.updateConfig(updates.retry);
    }

    if (updates.security && this.securityValidator) {
      this.securityValidator.updateConfig(updates.security);
    }

    if (updates.batch && this.batchManager) {
      this.batchManager.updateConfig(updates.batch);
    }

    if (updates.compression && this.compressionService) {
      this.compressionService.updateConfig(updates.compression);
    }

    if (updates.monitoring && this.sdkMonitor) {
      this.sdkMonitor.updateConfig(updates.monitoring);
    }
  }

  /**
   * 获取配置
   * @returns 当前配置的副本
   */
  getConfig(): EnhancedErrorReporterConfig {
    return { ...this.config };
  }

  /**
   * 测试连接
   * @returns Promise 包含连接测试结果的对象
   */
  async testConnection(): Promise<{ success: boolean; error?: string; responseTime?: number }> {
    try {
      const startTime = Date.now();
      const testPayload = {
        test: true,
        message: 'Connection test from Enhanced Node.js SDK',
        timestamp: new Date().toISOString(),
        project: this.projectName,
      };

      const response = await this.httpClient.post(this.webhookUrl, testPayload);
      const responseTime = Date.now() - startTime;

      return {
        success: response.status >= 200 && response.status < 300,
        responseTime,
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  /**
   * 验证配置
   * @returns 验证结果对象
   */
  validateConfiguration(): { valid: boolean; errors: string[]; warnings: string[] } {
    if (this.securityValidator) {
      return this.securityValidator.validateConfiguration(this.config);
    }

    const errors: string[] = [];
    const warnings: string[] = [];

    if (!this.webhookUrl) {
      errors.push('Webhook URL is required');
    }

    if (!this.projectName) {
      errors.push('Project name is required');
    }

    return { valid: errors.length === 0, errors, warnings };
  }

  /**
   * 销毁错误报告器，清理资源
   */
  destroy(): void {
    this.quotaManager?.destroy();
    this.sdkMonitor?.destroy();
    this.batchManager?.destroy();

    // 最终刷新尝试
    this.flush().catch(error => {
      console.error('Error during final flush:', error);
    });
  }
}